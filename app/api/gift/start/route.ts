import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminDb } from '@/lib/firebase-admin'
import { rateLimit } from '@/lib/rate-limit'
import { quoteDeposit } from '@/lib/deposit-pricing'
import { depositPlatformPercentServer, paystackFeePercentServer } from '@/lib/deposit-config'
import { GIFT_MAX, GIFT_MIN } from '@/lib/gift-online'

const phone = z.string().min(7).max(20).regex(/^[\d\s\+\-\(\)]+$/)
const Schema = z.object({
  tenantId:       z.string().min(1).max(128),
  valueGHS:       z.number().int().min(GIFT_MIN).max(GIFT_MAX),
  buyerName:      z.string().min(1).max(100).trim(),
  buyerPhone:     phone,
  buyerEmail:     z.string().email().max(200).optional().or(z.literal('')),
  recipientName:  z.string().min(1).max(100).trim(),
  recipientPhone: phone.optional().or(z.literal('')),
  message:        z.string().max(300).optional(),
})

// Starts a gift card payment on the server, so the amount, fee and split to the salon are fixed here
export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (!rateLimit(`gift:${ip}`, 10, 60_000).allowed) return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })

  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) return NextResponse.json({ error: 'Online gift cards are not available right now.' }, { status: 503 })

  const parsed = Schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Invalid input' }, { status: 400 })
  const d = parsed.data

  const settings = (await adminDb.collection('settings').doc(d.tenantId).get()).data()
  if (!settings) return NextResponse.json({ error: 'Salon not found' }, { status: 404 })
  const subaccount = settings.paystackSubaccountCode as string | undefined
  if (!subaccount || settings.giftCardsEnabled === false) {
    return NextResponse.json({ error: 'This salon does not sell gift cards online yet.' }, { status: 400 })
  }

  const q = quoteDeposit(d.valueGHS, paystackFeePercentServer(), depositPlatformPercentServer())
  const reference = `glowdesk-gift-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: d.buyerEmail || `${d.buyerPhone.replace(/\D/g, '')}@booking.glowdeskapp.online`,
      amount: q.totalPesewas,
      currency: 'GHS',
      reference,
      channels: ['mobile_money', 'card'],
      subaccount,
      transaction_charge: q.mainChargePesewas,
      bearer: 'account',
      metadata: {
        type: 'gift_card', tenantId: d.tenantId, valueGHS: q.depositGHS, feeGHS: q.feeGHS,
        buyerName: d.buyerName, buyerPhone: d.buyerPhone, recipientName: d.recipientName,
        recipientPhone: d.recipientPhone || '', message: d.message ?? '',
        custom_fields: [
          { display_name: 'Gift card',      variable_name: 'gift_card',    value: `GHS ${q.depositGHS.toFixed(2)}` },
          { display_name: 'Processing fee', variable_name: 'paystack_fee', value: `GHS ${q.feeGHS.toFixed(2)}` },
        ],
      },
    }),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.status) {
    console.error('[gift/start] initialize failed', json?.message)
    return NextResponse.json({ error: 'Could not start the payment. Please try again.' }, { status: 502 })
  }
  return NextResponse.json({ accessCode: json.data.access_code, reference: json.data.reference, totalGHS: q.totalGHS })
}
