import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth'
import { applySmsTopup } from '@/lib/sms-credits'

export async function POST(req: NextRequest) {
  const user = await getSessionUser()
  if (!user?.tenantId || user.role !== 'owner') return NextResponse.json({ error: 'Only the salon owner can buy text credits' }, { status: 403 })
  const { reference } = await req.json().catch(() => ({}))
  if (!reference || typeof reference !== 'string') return NextResponse.json({ error: 'Missing payment reference' }, { status: 400 })
  // Pack, salon and amount come from Paystack's record of the payment
  const r = await applySmsTopup({ reference, expectedTenantId: user.tenantId })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, credits: r.credits })
}
