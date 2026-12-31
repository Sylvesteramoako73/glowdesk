// Server only billing logic for GlowDesk's own plans (what salons pay GlowDesk).
import 'server-only'
import { adminDb } from '@/lib/firebase-admin'
import { verifyPayment, type VerifiedPayment } from '@/lib/services/paystack'
import type { TenantPlan } from '@/lib/types'

/** Monthly price in GHS. Must match the prices shown on the pricing page. */
export const PLAN_PRICES_GHS: Record<string, number> = {
  starter:    150,
  pro:        350,
  enterprise: 700,
}

export const BILLING_PERIOD_DAYS = 30
export const GRACE_DAYS          = 3

export function platformSecretKey() {
  return process.env.PAYSTACK_PLATFORM_SECRET_KEY ?? process.env.PAYSTACK_SECRET_KEY ?? null
}

/** True when a paid salon's month (plus grace days) has not run out. */
export function paidPeriodActive(tenant: { subscriptionStatus?: string; currentPeriodEnd?: string | null }) {
  if (tenant.subscriptionStatus !== 'active') return false
  // Salons that paid before periods were tracked keep access until an end date is set for them
  if (!tenant.currentPeriodEnd) return true
  const end = new Date(tenant.currentPeriodEnd).getTime() + GRACE_DAYS * 86400000
  return end > Date.now()
}

type ApplyResult = { ok: true; plan: string; periodEnd: string; alreadyApplied?: boolean } | { ok: false; error: string; status: number }

/**
 * Checks a Paystack payment against the plan price and the salon, then extends that salon's
 * paid month. Safe to call twice for the same reference (browser callback and webhook).
 */
export async function applyPlanPayment(opts: {
  reference: string
  expectedTenantId?: string        // the signed in salon, when called from the browser
  verified?: VerifiedPayment       // already verified data (webhook), else we verify here
}): Promise<ApplyResult> {
  const secret = platformSecretKey()
  if (!secret) return { ok: false, error: 'Payments are not configured', status: 503 }

  const v = opts.verified ?? await verifyPayment(opts.reference, secret)
  if (!v.success || !v.paid) return { ok: false, error: 'Payment not successful', status: 400 }

  const meta     = v.metadata ?? {}
  const plan     = String(meta.plan ?? '')
  const tenantId = String(meta.tenantId ?? '')
  const price    = PLAN_PRICES_GHS[plan]

  if (!price)                    return { ok: false, error: 'Unknown plan on this payment', status: 400 }
  if (!tenantId)                 return { ok: false, error: 'Payment is not linked to a salon', status: 400 }
  if (opts.expectedTenantId && opts.expectedTenantId !== tenantId) {
    return { ok: false, error: 'This payment belongs to another salon', status: 403 }
  }
  if ((v.currency ?? 'GHS') !== 'GHS') return { ok: false, error: 'Wrong currency', status: 400 }
  if (Math.round(v.amount * 100) !== price * 100) {
    return { ok: false, error: `Amount paid does not match the ${plan} plan`, status: 400 }
  }

  const tenantRef  = adminDb.collection('tenants').doc(tenantId)
  const paymentRef = adminDb.collection('billingPayments').doc(opts.reference)

  const result = await adminDb.runTransaction(async tx => {
    const [tenantSnap, paySnap] = await Promise.all([tx.get(tenantRef), tx.get(paymentRef)])
    if (!tenantSnap.exists) return { ok: false as const, error: 'Salon not found', status: 404 }

    if (paySnap.exists) {
      const t = tenantSnap.data()!
      return { ok: true as const, plan: t.plan, periodEnd: t.currentPeriodEnd ?? '', alreadyApplied: true }
    }

    const t     = tenantSnap.data()!
    const now   = Date.now()
    const prev  = t.currentPeriodEnd ? new Date(t.currentPeriodEnd).getTime() : 0
    const start = Math.max(now, prev)            // paying early adds a month on top
    const end   = new Date(start + BILLING_PERIOD_DAYS * 86400000).toISOString()
    const nowIso = new Date(now).toISOString()

    tx.set(paymentRef, {
      tenantId, plan, amountGHS: v.amount, currency: v.currency ?? 'GHS',
      customerCode: v.customerCode ?? null, periodEnd: end, createdAt: nowIso,
    })
    tx.update(tenantRef, {
      plan:                 plan as TenantPlan,
      subscriptionStatus:   'active',
      currentPeriodEnd:     end,
      lastPaymentRef:       opts.reference,
      lastPaymentAt:        nowIso,
      paystackCustomerCode: v.customerCode ?? t.paystackCustomerCode ?? null,
      updatedAt:            nowIso,
    })
    return { ok: true as const, plan, periodEnd: end }
  })

  if (result.ok && !(result as any).alreadyApplied) {
    await import('@/lib/services/platform-messages')
      .then(m => m.noticePayment(tenantId, opts.reference, { amount: v.amount, plan, periodEnd: (result as any).periodEnd }))
      .catch(() => {})
  }
  return result
}
