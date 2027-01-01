import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { adminDb } from '@/lib/firebase-admin'
import { applyPlanPayment } from '@/lib/billing'

function signatureMatches(body: string, signature: string, secret: string) {
  const expected = createHmac('sha512', secret).update(body).digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  // The platform account and the deposits account may be the same or different Paystack accounts
  const secrets = [process.env.PAYSTACK_PLATFORM_SECRET_KEY, process.env.PAYSTACK_SECRET_KEY]
    .filter((s): s is string => !!s)
  if (!secrets.length) {
    console.error('[billing/webhook] no Paystack secret configured')
    // 500 makes Paystack retry later instead of silently dropping the event
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const body      = await req.text()
  const signature = req.headers.get('x-paystack-signature') ?? ''
  if (!secrets.some(s => signatureMatches(body, signature, s))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = JSON.parse(body)
  const { event: type, data } = event
  const customerCode: string | undefined = data?.customer?.customer_code

  async function findTenantByCustomer(code: string) {
    const snap = await adminDb.collection('tenants')
      .where('paystackCustomerCode', '==', code).limit(1).get()
    return snap.empty ? null : snap.docs[0]
  }

  // A plan payment: extend the salon's month even if the owner closed the browser before it finished.
  // Booking deposits also arrive here; they carry no plan, so they are ignored.
  if (type === 'charge.success') {
    let meta = data?.metadata
    if (typeof meta === 'string') { try { meta = JSON.parse(meta) } catch { meta = {} } }
    if (meta?.type === 'gift_card' && meta?.tenantId && data?.reference) {
      // Makes the card even if the buyer closed the page before it finished
      const { completeGiftPurchase } = await import('@/lib/gift-online')
      const r = await completeGiftPurchase(String(data.reference), String(meta.tenantId))
      if (!r.ok) console.error('[billing/webhook] gift card not made', data.reference, r.error)
    } else if (meta?.type === 'sms_topup' && meta?.tenantId && data?.reference) {
      const { applySmsTopup } = await import('@/lib/sms-credits')
      const r = await applySmsTopup({ reference: String(data.reference) })
      if (!r.ok) console.error('[billing/webhook] text top up not applied', data.reference, r.error)
    } else if (meta?.plan && meta?.tenantId && data?.reference) {
      const result = await applyPlanPayment({ reference: String(data.reference) })
      if (!result.ok) console.error('[billing/webhook] plan payment not applied', data.reference, result.error)
    }
  }

  if (type === 'subscription.disable' || type === 'subscription.expiry_card') {
    if (!customerCode) return NextResponse.json({ ok: true })
    const doc = await findTenantByCustomer(customerCode)
    if (doc) {
      await doc.ref.update({ subscriptionStatus: 'cancelled', updatedAt: new Date().toISOString() })
    }
  }

  if (type === 'invoice.payment_failed') {
    if (!customerCode) return NextResponse.json({ ok: true })
    const doc = await findTenantByCustomer(customerCode)
    if (doc) {
      await doc.ref.update({ subscriptionStatus: 'past_due', updatedAt: new Date().toISOString() })
    }
  }

  return NextResponse.json({ ok: true })
}
