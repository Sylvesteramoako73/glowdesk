// Server only: monthly text bundles per plan, paid top ups, and what to do when a salon runs out.
import 'server-only'
import { adminDb, FieldValue } from '@/lib/firebase-admin'

/** Texts included every month, by plan. Override with SMS_BUNDLE_<PLAN> in Vercel. */
const DEFAULT_BUNDLES: Record<string, number> = { trial: 30, starter: 100, pro: 300, enterprise: 1000 }

/** Messages that keep sending even when a salon has used everything. */
const ESSENTIAL_KINDS = new Set(['booking_confirmation', 'before_appointment', 'no_show', 'test'])

export function bundleForPlan(plan: string) {
  const env = Number(process.env[`SMS_BUNDLE_${plan.toUpperCase()}`])
  return Number.isFinite(env) && env >= 0 && process.env[`SMS_BUNDLE_${plan.toUpperCase()}`] ? env : (DEFAULT_BUNDLES[plan] ?? DEFAULT_BUNDLES.starter)
}

/** What GlowDesk pays mNotify per text, and the markup on top up packs. */
export function smsCostGHS()     { const n = Number(process.env.MNOTIFY_COST_PER_SMS_GHS ?? 0.031); return n > 0 ? n : 0.031 }
export function topupMarkupPct() { const n = Number(process.env.SMS_TOPUP_MARKUP_PCT ?? 80);        return n >= 0 ? n : 80 }

export const TOPUP_PACK_SIZES = [200, 500, 1000]

export function topupPacks() {
  return TOPUP_PACK_SIZES.map(credits => ({
    id:       `sms${credits}`,
    credits,
    priceGHS: Math.max(5, Math.ceil(credits * smsCostGHS() * (1 + topupMarkupPct() / 100))),
  }))
}

export function creditsFor(text: string) {
  const len = text.length
  return len <= 160 ? 1 : Math.ceil(len / 153)
}

const monthKey = () => new Date().toISOString().slice(0, 7)

/**
 * Reserves credits for one text before it is sent. Uses the monthly bundle first, then top up
 * credits. When both are used up, only essential messages go out (and are recorded as over the bundle).
 */
export async function reserveCredits(tenantId: string, kind: string | undefined, needed: number)
  : Promise<{ ok: true; source: 'bundle' | 'topup' | 'overage'; month: string } | { ok: false; reason: string }> {
  const month     = monthKey()
  const usageRef  = adminDb.collection('smsUsage').doc(`${tenantId}_${month}`)
  const tenantRef = adminDb.collection('tenants').doc(tenantId)

  const result = await adminDb.runTransaction(async tx => {
    const [usageSnap, tenantSnap] = await Promise.all([tx.get(usageRef), tx.get(tenantRef)])
    const tenant = tenantSnap.data() ?? {}
    const bundle = bundleForPlan(String(tenant.plan ?? 'trial'))
    const used   = Number(usageSnap.data()?.bundleCredits ?? 0)
    const topup  = Number(tenant.smsTopupBalance ?? 0)
    const now    = new Date().toISOString()
    const base   = { tenantId, month, bundle, updatedAt: now }

    let source: 'bundle' | 'topup' | 'overage'
    if (used + needed <= bundle) {
      source = 'bundle'
      tx.set(usageRef, { ...base, bundleCredits: FieldValue.increment(needed), credits: FieldValue.increment(needed), messages: FieldValue.increment(1) }, { merge: true })
    } else if (topup >= needed) {
      source = 'topup'
      tx.set(usageRef, { ...base, topupCredits: FieldValue.increment(needed), credits: FieldValue.increment(needed), messages: FieldValue.increment(1) }, { merge: true })
      tx.update(tenantRef, { smsTopupBalance: FieldValue.increment(-needed) })
    } else if (ESSENTIAL_KINDS.has(kind ?? '')) {
      source = 'overage'
      tx.set(usageRef, { ...base, overageCredits: FieldValue.increment(needed), credits: FieldValue.increment(needed), messages: FieldValue.increment(1) }, { merge: true })
    } else {
      return { ok: false as const, reason: 'No text credits left this month' }
    }

    // One warning a month when the bundle passes 80%
    const warned = usageSnap.data()?.warned80 === true
    const after  = source === 'bundle' ? used + needed : used
    const warn   = !warned && bundle > 0 && after >= bundle * 0.8
    if (warn) tx.set(usageRef, { warned80: true }, { merge: true })
    return { ok: true as const, source, month, warn, bundle, after }
  })

  // Let the owner know by text too, from GlowDesk's own credit (once a month each).
  const notify = (level: 'low' | 'out', used?: number, bundle?: number) =>
    import('@/lib/services/platform-messages').then(m => m.noticeSmsLevel(tenantId, level, month, used, bundle)).catch(() => {})
  if (result.ok && (result as any).warn) await notify('low', (result as any).after, (result as any).bundle)
  if (!result.ok || result.source === 'overage') await notify('out')

  if (result.ok && (result as any).warn) {
    await adminDb.collection('notifications').add({
      tenantId, type: 'payment', read: false, createdAt: new Date().toISOString(), link: '/',
      title: 'Text messages running low',
      body:  `You have used ${(result as any).after} of your ${(result as any).bundle} texts this month. Buy a top up so reminders keep going.`,
    }).catch(() => {})
  }
  return result.ok ? { ok: true, source: result.source, month: result.month } : result
}

/** Gives credits back when a reserved text failed to send. */
export async function refundCredits(tenantId: string, month: string, source: 'bundle' | 'topup' | 'overage', n: number) {
  const usageRef = adminDb.collection('smsUsage').doc(`${tenantId}_${month}`)
  const field    = source === 'bundle' ? 'bundleCredits' : source === 'topup' ? 'topupCredits' : 'overageCredits'
  await usageRef.set({ [field]: FieldValue.increment(-n), credits: FieldValue.increment(-n), messages: FieldValue.increment(-1) }, { merge: true }).catch(() => {})
  if (source === 'topup') await adminDb.collection('tenants').doc(tenantId).update({ smsTopupBalance: FieldValue.increment(n) }).catch(() => {})
}

export async function smsStatus(tenantId: string) {
  const month = monthKey()
  const [usageSnap, tenantSnap] = await Promise.all([
    adminDb.collection('smsUsage').doc(`${tenantId}_${month}`).get(),
    adminDb.collection('tenants').doc(tenantId).get(),
  ])
  const tenant = tenantSnap.data() ?? {}
  const bundle = bundleForPlan(String(tenant.plan ?? 'trial'))
  const used   = Number(usageSnap.data()?.bundleCredits ?? 0)
  return {
    month, bundle, used,
    left:    Math.max(0, bundle - used),
    topup:   Number(tenant.smsTopupBalance ?? 0),
    sentThisMonth: Number(usageSnap.data()?.messages ?? 0),
    packs:   topupPacks(),
    enabled: !!process.env.MNOTIFY_API_KEY,
  }
}

/** Adds a paid top up pack after checking the payment with Paystack. Safe to call twice. */
export async function applySmsTopup(opts: { reference: string; expectedTenantId?: string }) {
  const { verifyPayment } = await import('@/lib/services/paystack')
  const { platformSecretKey } = await import('@/lib/billing')
  const secret = platformSecretKey()
  if (!secret) return { ok: false as const, error: 'Payments are not configured', status: 503 }

  const v = await verifyPayment(opts.reference, secret)
  if (!v.success || !v.paid) return { ok: false as const, error: 'Payment not successful', status: 400 }
  const meta     = v.metadata ?? {}
  const tenantId = String(meta.tenantId ?? '')
  const pack     = topupPacks().find(p => p.id === String(meta.pack ?? ''))
  if (meta.type !== 'sms_topup' || !pack || !tenantId) return { ok: false as const, error: 'Not a text top up payment', status: 400 }
  if (opts.expectedTenantId && opts.expectedTenantId !== tenantId) return { ok: false as const, error: 'This payment belongs to another salon', status: 403 }
  if ((v.currency ?? 'GHS') !== 'GHS' || Math.round(v.amount * 100) < pack.priceGHS * 100) {
    return { ok: false as const, error: 'Amount paid does not match the pack', status: 400 }
  }

  const payRef    = adminDb.collection('billingPayments').doc(opts.reference)
  const tenantRef = adminDb.collection('tenants').doc(tenantId)
  return adminDb.runTransaction(async tx => {
    const [paySnap, tenantSnap] = await Promise.all([tx.get(payRef), tx.get(tenantRef)])
    if (!tenantSnap.exists) return { ok: false as const, error: 'Salon not found', status: 404 }
    if (paySnap.exists) return { ok: true as const, credits: pack.credits, alreadyApplied: true }
    tx.set(payRef, { tenantId, type: 'sms_topup', pack: pack.id, credits: pack.credits, amountGHS: v.amount, createdAt: new Date().toISOString() })
    tx.update(tenantRef, { smsTopupBalance: FieldValue.increment(pack.credits), updatedAt: new Date().toISOString() })
    return { ok: true as const, credits: pack.credits }
  }).then(async r => {
    if (r.ok && !(r as any).alreadyApplied) {
      await import('@/lib/services/platform-messages')
        .then(m => m.noticePayment(tenantId, opts.reference, { credits: pack.credits }))
        .catch(() => {})
    }
    return r
  })
}
