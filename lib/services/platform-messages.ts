// Server only: texts from GlowDesk itself to salon owners (never to a salon's clients).
// They go from GlowDesk's own mNotify credit under the GlowDesk sender name and never use a salon's bundle.
import 'server-only'
import { adminDb } from '@/lib/firebase-admin'
import { sendSMS, normalizeLocalPhone } from '@/lib/services/messaging'
import { APP_URL } from '@/lib/marketing/site'
import { SUPPORT_PHONE } from '@/lib/support'

export type PlatformKind =
  | 'admin_message' | 'admin_test'
  | 'renewal_3d' | 'renewal_today' | 'renewal_grace'
  | 'trial_3d' | 'trial_today'
  | 'sms_low' | 'sms_out'

const PRICING = `${APP_URL.replace(/^https?:\/\//, '')}/pricing`

/** Hour in Accra (GMT, no daylight saving). */
const accraHour = () => new Date().getUTCHours()
export const inQuietHours = () => { const h = accraHour(); return h >= 21 || h < 8 }

/** The best number to reach a salon's owner: the salon's phone, its WhatsApp, then the owner's own profile. */
export async function ownerContact(tenantId: string) {
  const [tSnap, sSnap] = await Promise.all([
    adminDb.collection('tenants').doc(tenantId).get(),
    adminDb.collection('settings').doc(tenantId).get(),
  ])
  const t = tSnap.data() ?? {}
  const s = sSnap.data() ?? {}
  let phone = String(s.phone ?? s.whatsappNumber ?? '').trim()
  let ownerName = ''
  if (t.ownerId) {
    const u = (await adminDb.collection('users').doc(String(t.ownerId)).get()).data() ?? {}
    ownerName = String(u.name ?? '')
    if (!phone) phone = String(u.phone ?? '').trim()
  }
  return {
    tenantId,
    salon:     String(s.salonName ?? t.name ?? 'your salon'),
    ownerName,
    phone:     phone || null,
    optedOut:  t.platformTextsOptOut === true,
    plan:      String(t.plan ?? 'trial'),
    status:    String(t.subscriptionStatus ?? ''),
  }
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? ''

export function fillTemplate(text: string, c: { salon: string; ownerName: string }) {
  return text
    .replace(/\{\{\s*salon\s*\}\}/gi, c.salon)
    .replace(/\{\{\s*name\s*\}\}/gi, firstName(c.ownerName) || 'there')
}

async function logSend(entry: Record<string, unknown>) {
  await adminDb.collection('platformSmsLogs').add({ ...entry, createdAt: new Date().toISOString() }).catch(() => {})
}

/** Sends one text from GlowDesk and logs it. */
async function sendOne(to: string, message: string, meta: { tenantId: string | null; kind: PlatformKind; batchId?: string }) {
  const clean = message.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim()
  const res   = await sendSMS(to, clean)
  await logSend({
    tenantId: meta.tenantId, kind: meta.kind, batchId: meta.batchId ?? null,
    to: normalizeLocalPhone(to), message: clean,
    status: res.success ? (res.mock ? 'mock' : 'sent') : 'failed',
    error: res.error ?? null, credits: (res as any).credits ?? null,
  })
  return res
}

/** A test from the admin page. It only ever goes to GlowDesk's own support number. */
export async function sendAdminTest(message?: string) {
  const text = (message?.trim() || 'GlowDesk test: texts from the GlowDesk admin page are working.').slice(0, 480)
  return sendOne(SUPPORT_PHONE, text, { tenantId: null, kind: 'admin_test' })
}

/** A message from the admin page to one, some or all salon owners. */
export async function sendAdminMessage(tenantIds: string[], message: string) {
  const batchId = `b${Date.now()}`
  const results = { sent: 0, failed: 0, skipped: [] as { salon: string; reason: string }[] }
  const seen    = new Set<string>()
  for (const id of tenantIds) {
    const c = await ownerContact(id)
    if (!c.phone)    { results.skipped.push({ salon: c.salon, reason: 'No phone number' }); continue }
    if (c.optedOut)  { results.skipped.push({ salon: c.salon, reason: 'Turned off texts from GlowDesk' }); continue }
    const key = normalizeLocalPhone(c.phone)
    if (seen.has(key)) { results.skipped.push({ salon: c.salon, reason: 'Same number as another salon' }); continue }
    seen.add(key)
    const r = await sendOne(c.phone, fillTemplate(message, c).slice(0, 480), { tenantId: id, kind: 'admin_message', batchId })
    r.success ? results.sent++ : results.failed++
  }
  return { batchId, ...results }
}

/**
 * An automatic account notice. Each notice goes once (kind + key), respects the owner's opt out,
 * and waits out quiet hours (it is tried again on the next run).
 */
export async function sendAccountNotice(tenantId: string, kind: PlatformKind, key: string, build: (c: Awaited<ReturnType<typeof ownerContact>>) => string) {
  if (!process.env.MNOTIFY_API_KEY) return { sent: false, reason: 'texting off' }
  if (inQuietHours())               return { sent: false, reason: 'quiet hours' }
  const ref = adminDb.collection('platformNotices').doc(`${tenantId}_${kind}_${key}`)
  if ((await ref.get()).exists)     return { sent: false, reason: 'already sent' }
  const c = await ownerContact(tenantId)
  if (!c.phone || c.optedOut)       return { sent: false, reason: c.phone ? 'opted out' : 'no phone' }
  try { await ref.create({ tenantId, kind, key, createdAt: new Date().toISOString() }) }
  catch { return { sent: false, reason: 'already sent' } }
  const r = await sendOne(c.phone, build(c), { tenantId, kind })
  if (!r.success) await ref.delete().catch(() => {})
  return { sent: r.success, reason: r.error ?? null }
}

const dayDiff = (iso: string) => {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0)
  const d = new Date(iso);  d.setUTCHours(0, 0, 0, 0)
  return Math.round((d.getTime() - today.getTime()) / 86400000)
}
const short = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Daily run: plan renewals and trials that are about to end. */
export async function runAccountNotices() {
  const out = { checked: 0, sent: 0 }
  const snap = await adminDb.collection('tenants').get()
  for (const doc of snap.docs) {
    const t = doc.data()
    out.checked++
    const status = String(t.subscriptionStatus ?? '')
    if (status === 'active' && t.currentPeriodEnd) {
      const end  = String(t.currentPeriodEnd)
      const diff = dayDiff(end)
      const plan = String(t.plan ?? '').replace(/^\w/, (m: string) => m.toUpperCase())
      const tries: [PlatformKind, string][] = diff === 3 ? [['renewal_3d', end]] : diff === 0 ? [['renewal_today', end]] : diff === -2 ? [['renewal_grace', end]] : []
      for (const [kind, key] of tries) {
        const r = await sendAccountNotice(doc.id, kind, key, () =>
          kind === 'renewal_3d'    ? `GlowDesk: your ${plan} plan is due for renewal on ${short(end)}. Renew at ${PRICING} to keep bookings and reminders running.` :
          kind === 'renewal_today' ? `GlowDesk: your ${plan} plan ends today. Renew at ${PRICING} to keep your salon running without a break.` :
                                     `GlowDesk: your plan ended on ${short(end)} and your account pauses tomorrow. Renew now at ${PRICING}.`)
        if (r.sent) out.sent++
      }
    }
    if (status === 'trialing' && t.trialEndsAt) {
      const end  = String(t.trialEndsAt)
      const diff = dayDiff(end)
      const kind: PlatformKind | null = diff === 3 ? 'trial_3d' : diff === 0 ? 'trial_today' : null
      if (kind) {
        const r = await sendAccountNotice(doc.id, kind, end, () =>
          kind === 'trial_3d'
            ? `GlowDesk: your free trial ends on ${short(end)}. Pick a plan at ${PRICING} to keep your bookings and clients.`
            : `GlowDesk: your free trial ends today. Pick a plan at ${PRICING} so your salon keeps running.`)
        if (r.sent) out.sent++
      }
    }
  }
  return out
}

/** Called when a salon's texts pass 80% or run out. Once a month each. */
export function noticeSmsLevel(tenantId: string, level: 'low' | 'out', month: string, used?: number, bundle?: number) {
  return sendAccountNotice(tenantId, level === 'low' ? 'sms_low' : 'sms_out', month, () =>
    level === 'low'
      ? `GlowDesk: you have used ${used} of your ${bundle} texts this month. Top up from your dashboard so reminders keep going.`
      : `GlowDesk: your texts for this month are used up. Confirmations still go out. Top up from your dashboard to restart birthday and offer texts.`)
}
