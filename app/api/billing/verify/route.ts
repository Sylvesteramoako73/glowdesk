import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth'
import { applyPlanPayment } from '@/lib/billing'

export async function POST(req: NextRequest) {
  const user = await getSessionUser()
  if (!user?.tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (user.role !== 'owner') return NextResponse.json({ error: 'Only the salon owner can pay' }, { status: 403 })

  const { reference } = await req.json().catch(() => ({}))
  if (!reference || typeof reference !== 'string') {
    return NextResponse.json({ error: 'Missing payment reference' }, { status: 400 })
  }

  // The plan, salon and amount all come from Paystack's record, never from the browser
  const result = await applyPlanPayment({ reference, expectedTenantId: user.tenantId })
  if (!result.ok) {
    console.error('[billing/verify]', reference, result.error)
    return NextResponse.json({ error: result.error }, { status: result.status })
  }
  return NextResponse.json({ ok: true, plan: result.plan, periodEnd: result.periodEnd })
}
