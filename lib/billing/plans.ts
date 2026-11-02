// Single source of truth for plan prices. The pricing page, the marketing site,
// the admin pages and the payment check all read from here.
export type PlanId = 'starter' | 'pro' | 'enterprise'

export const BILLING_PLANS: {
  id: PlanId
  name: string
  priceGHS: number
  desc: string
  features: string[]
  popular: boolean
}[] = [
  {
    id: 'starter', name: 'Starter', priceGHS: 150, popular: false,
    desc: 'Perfect for a single-location salon',
    features: [
      'Unlimited appointments & clients',
      '1 branch / location',
      'Up to 5 staff accounts',
      'Basic analytics',
      'Service receipts & invoices',
      'Paystack payment collection',
    ],
  },
  {
    id: 'pro', name: 'Pro', priceGHS: 350, popular: true,
    desc: 'For growing salons with multiple branches',
    features: [
      'Everything in Starter',
      'Unlimited branches',
      'Unlimited staff accounts',
      'Apprenticeship management',
      'Advanced analytics & payroll',
      'Automations (SMS / WhatsApp)',
      'Gift cards & loyalty tiers',
      'Priority support',
    ],
  },
  {
    id: 'enterprise', name: 'Enterprise', priceGHS: 700, popular: false,
    desc: 'For salon chains & franchise groups',
    features: [
      'Everything in Pro',
      'Custom subdomain (yoursalon.glowdesk.app)',
      'White-label receipts & certificates',
      'Dedicated account manager',
      'Custom integrations',
      'SLA guarantee',
    ],
  },
]

export const PLAN_PRICE = Object.fromEntries(BILLING_PLANS.map(p => [p.id, p.priceGHS])) as Record<PlanId, number>

export function planById(id: string) {
  return BILLING_PLANS.find(p => p.id === id) ?? null
}

/** Each payment buys one month from today, or from the current paid date if later. */
export function extendPaidUntil(current: string | null | undefined): string {
  const base = current && new Date(current) > new Date() ? new Date(current) : new Date()
  base.setMonth(base.getMonth() + 1)
  return base.toISOString()
}

/** An active plan lapses after paidUntil. Older accounts have no paidUntil and stay active. */
export function isPaidPlanActive(tenant: { subscriptionStatus?: string | null; paidUntil?: string | null }): boolean {
  if (tenant.subscriptionStatus !== 'active') return false
  return !tenant.paidUntil || new Date(tenant.paidUntil) > new Date()
}
