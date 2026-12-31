// Server only: texts from GlowDesk itself to salon owners (never to a salon's clients).
// They go from GlowDesk's own mNotify credit under the GlowDesk sender name and never use a salon's bundle.
import 'server-only'
import { adminDb } from '@/lib/firebase-admin'
import { sendSMS, normalizeLocalPhone } from '@/lib/services/messaging'
import { APP_URL } from '@/lib/marketing/site'
import { SUPPORT_PHONE } from '@/lib/support'

import { NOTICE_DEFS, renderNotice, SAMPLE_VARS, type NoticeKind } from '@/lib/platform-notice-defaults'

export type PlatformKind = 'admin_message' | 'admin_test' | 'signup_alert' | NoticeKind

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
export async function sendOne(to: string, message: string, meta: { tenantId: string | null; kind: PlatformKind; batchId?: string }) {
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

/** Saved switches and wording for the automatic texts, merged over the defaults. */
export async function getNoticeConfig() {
  const saved = (await adminDb.collection('platformConfig').doc('notices').get()).data() ?? {}
  return NOTICE_DEFS.map(d => {
    const v = (saved as any)[d.kind] ?? {}
    return { ...d, enabled: v.enabled !== false, text: typeof v.text === 'string' && v.text.trim() ? v.text : d.text, defaultText: d.text, edited: typeof v.text === 'string' && v.text.trim() !== '' && v.text !== d.text }
  })
}

export async function saveNoticeConfig(kind: NoticeKind, patch: { enabled?: boolean; text?: string | null }) {
  if (!NOTICE_DEFS.some(d => d.kind === kind)) throw new Error('Unknown text')
  const val: Record<string, unknown> = {}
  if (typeof patch.enabled === 'boolean') val.enabled = patch.enabled
  if (patch.text !== undefined) val.text = patch.text ? String(patch.text).slice(0, 480) : ''
  await adminDb.collection('platformConfig').doc('notices').set({ [kind]: val, updatedAt: new Date().toISOString() }, { merge: true })
}

/** Sends an automatic text's current wording, with sample details, to GlowDesk's own number only. */
export async function sendNoticeTest(kind: NoticeKind) {
  const def = (await getNoticeConfig()).find(d => d.kind === kind)
  if (!def) return { success: false, error: 'Unknown text' }
  return sendOne(SUPPORT_PHONE, renderNotice(def.text, SAMPLE_VARS), { tenantId: null, kind: 'admin_test' })
}

/**
 * An automatic account notice. Each notice goes once (kind + key), only if switched on,
 * respects the owner's opt out, and waits out quiet hours (it is tried again on the next run).
 */
export async function sendAccountNotice(tenantId: string, kind: NoticeKind, key: string, vars: Record<string, string> = {}) {
  if (!process.env.MNOTIFY_API_KEY) return { sent: false, reason: 'texting off' }
  if (inQuietHours())               return { sent: false, reason: 'quiet hours' }
  const def = (await getNoticeConfig()).find(d => d.kind === kind)
  if (!def?.enabled)                return { sent: false, reason: 'switched off' }
  const ref = adminDb.collection('platformNotices').doc(`${tenantId}_${kind}_${key}`)
  if ((await ref.get()).exists)     return { sent: false, reason: 'already sent' }
  const c = await ownerContact(tenantId)
  if (!c.phone || c.optedOut)       return { sent: false, reason: c.phone ? 'opted out' : 'no phone' }
  try { await ref.create({ tenantId, kind, key, createdAt: new Date().toISOString() }) }
  catch { return { sent: false, reason: 'already sent' } }
  const text = renderNotice(def.text, {
    name: firstName(c.ownerName) || 'there', salon: c.salon, link: PRICING,
    plan: c.plan.replace(/^\w/, m => m.toUpperCase()), ...vars,
  })
  const r = await sendOne(c.phone, text, { tenantId, kind })
  if (!r.success) await ref.delete().catch(() => {})
  return { sent: r.success, reason: r.error ?? null }
}

const dayDiff = (iso: string) => {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0)
  const d = new Date(iso);  d.setUTCHours(0, 0, 0, 0)
  return Math.round((d.getTime() - today.getTime()) / 86400000)
}
const short = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthKey = () => new Date().toISOString().slice(0, 7)

/** Daily run: welcome, trials, renewals, deposits not set up, and salons gone quiet. */
export async function runAccountNotices() {
  const out = { checked: 0, sent: 0 }
  const now = Date.now()
  const [tenants, settings, recentAppts] = await Promise.all([
    adminDb.collection('tenants').get(),
    adminDb.collection('settings').get(),
    adminDb.collection('appointments').where('createdAt', '>=', new Date(now - 14 * 86400000).toISOString()).select('tenantId').get(),
  ])
  const settingsById = new Map(settings.docs.map(d => [d.id, d.data()]))
  const busy = new Set(recentAppts.docs.map(d => String(d.data().tenantId ?? '')))
  const count = (r: { sent: boolean }) => { if (r.sent) out.sent++ }

  for (const doc of tenants.docs) {
    const t = doc.data(); const s = settingsById.get(doc.id) ?? {}
    out.checked++
    const status  = String(t.subscriptionStatus ?? '')
    const ageDays = t.createdAt ? (now - new Date(String(t.createdAt)).getTime()) / 86400000 : 999

    // Welcome: catches salons that joined during quiet hours (sent once)
    if (ageDays <= 7) count(await sendAccountNotice(doc.id, 'welcome', 'once'))

    if (status === 'active' && t.currentPeriodEnd) {
      const end = String(t.currentPeriodEnd); const diff = dayDiff(end)
      const kind: NoticeKind | null = diff === 3 ? 'renewal_3d' : diff === 0 ? 'renewal_today' : diff === -2 ? 'renewal_grace' : null
      if (kind) count(await sendAccountNotice(doc.id, kind, end, { date: short(end) }))
    }
    if (status === 'trialing' && t.trialEndsAt) {
      const end = String(t.trialEndsAt); const diff = dayDiff(end)
      const kind: NoticeKind | null = diff === 3 ? 'trial_3d' : diff === 0 ? 'trial_today' : null
      if (kind) count(await sendAccountNotice(doc.id, kind, end, { date: short(end) }))
    }
    // Paying salons with no payout account, from 3 days after joining, once a month
    if (status === 'active' && ageDays >= 3 && !s.paystackSubaccountCode && !s.paystackRecipientCode) {
      count(await sendAccountNotice(doc.id, 'payout_nudge', monthKey()))
    }
    // No new bookings in 14 days, for salons older than 14 days, once a month
    if ((status === 'active' || status === 'trialing') && ageDays >= 14 && !busy.has(doc.id)) {
      const slug = String(t.slug ?? '')
      count(await sendAccountNotice(doc.id, 'quiet_14d', monthKey(), { bookingLink: slug ? `${APP_URL.replace(/^https?:\/\//, '')}/book/${slug}` : `${APP_URL.replace(/^https?:\/\//, '')}` }))
    }
  }
  // Texts to GlowDesk's owner about salons that signed up overnight
  await import('@/lib/services/signup-alert').then(m => m.sendPendingSignupTexts()).catch(() => {})
  return out
}

/** Called when a salon's texts pass 80% or run out. Once a month each. */
export function noticeSmsLevel(tenantId: string, level: 'low' | 'out', month: string, used?: number, bundle?: number) {
  return sendAccountNotice(tenantId, level === 'low' ? 'sms_low' : 'sms_out', month, { used: String(used ?? ''), bundle: String(bundle ?? '') })
}

/** Called right after a plan payment or a text top up is applied. */
export function noticePayment(tenantId: string, reference: string, vars: { amount?: number; plan?: string; periodEnd?: string; credits?: number }) {
  if (vars.credits) return sendAccountNotice(tenantId, 'topup_thanks', reference, { credits: String(vars.credits) })
  return sendAccountNotice(tenantId, 'payment_thanks', reference, {
    amount: String(vars.amount ?? ''), date: vars.periodEnd ? short(vars.periodEnd) : '',
    ...(vars.plan ? { plan: vars.plan.replace(/^\w/, m => m.toUpperCase()) } : {}),
  })
}
