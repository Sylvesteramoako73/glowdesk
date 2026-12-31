import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adminDb } from '@/lib/firebase-admin'
import { rateLimit } from '@/lib/rate-limit'
import { quoteDeposit } from '@/lib/deposit-pricing'
import { depositPlatformPercentServer, paystackFeePercentServer } from '@/lib/deposit-config'

// Starts a deposit payment on the server, so the amount, the client fee and the split
// to the salon can't be changed in the browser.
const Schema = z.object({
  tenantId:   z.string().min(1).max(128),
  serviceIds: z.array(z.string().min(1).max(128)).min(1).max(10),
  name:       z.string().min(1).max(100).trim(),
  phone:      z.string().min(7).max(20).regex(/^[\d\s\+\-\(\)]+$/),
  email:      z.string().email().max(200).optional().or(z.literal('')),
})

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const { allowed } = rateLimit(`deposit:${ip}`, 10, 60_000)
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })

  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) return NextResponse.json({ error: 'Online deposits are not available right now.' }, { status: 503 })

  const parsed = Schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  const { tenantId, serviceIds, name, phone, email } = parsed.data

  const settings = (await adminDb.collection('settings').doc(tenantId).get()).data()
  if (!settings) return NextResponse.json({ error: 'Salon not found' }, { status: 404 })
  const subaccount = settings.paystackSubaccountCode as string | undefined
  if (!subaccount && !settings.paystackRecipientCode) {
    return NextResponse.json({ error: 'This salon does not take online deposits yet.' }, { status: 400 })
  }

  const snaps = await Promise.all(serviceIds.map(id => adminDb.collection('services').doc(id).get()))
  if (snaps.some(s => !s.exists || s.data()?.tenantId !== tenantId || s.data()?.isActive === false)) {
    return NextResponse.json({ error: 'One of the selected services is not available.' }, { status: 400 })
  }
  const total      = snaps.reduce((sum, s) => sum + (Number(s.data()?.price) || 0), 0)
  const depositPct = Number(settings.depositPct ?? 0)
  const deposit    = depositPct > 0 ? Math.round(total * depositPct / 100) : 0
  if (deposit <= 0) return NextResponse.json({ error: 'No deposit is needed for this booking.' }, { status: 400 })

  const q = quoteDeposit(deposit, paystackFeePercentServer(), depositPlatformPercentServer())
  const reference = `glowdesk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const body: Record<string, unknown> = {
    email:     email || `${phone.replace(/\D/g, '')}@booking.glowdeskapp.online`,
    amount:    q.totalPesewas,
    currency:  'GHS',
    reference,
    channels:  ['mobile_money', 'card'],
    metadata:  {
      tenantId, name, phone,
      depositGHS: q.depositGHS, feeGHS: q.feeGHS,
      custom_fields: [
        { display_name: 'Deposit',        variable_name: 'deposit',     value: `GHS ${q.depositGHS.toFixed(2)}` },
        { display_name: 'Processing fee', variable_name: 'paystack_fee', value: `GHS ${q.feeGHS.toFixed(2)}` },
      ],
    },
  }
  if (subaccount) {
    // GlowDesk's account keeps its share plus the fee and pays Paystack from it,
    // so the salon receives its full share of the deposit
    body.subaccount         = subaccount
    body.transaction_charge = q.mainChargePesewas
    body.bearer             = 'account'
  }

  const res  = await fetch('https://api.paystack.co/transaction/initialize', {
    method:  'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.status) {
    console.error('[book/deposit] initialize failed', json?.message)
    return NextResponse.json({ error: 'Could not start the payment. Please try again.' }, { status: 502 })
  }

  return NextResponse.json({
    accessCode: json.data.access_code,
    reference:  json.data.reference,
    depositGHS: q.depositGHS,
    feeGHS:     q.feeGHS,
    totalGHS:   q.totalGHS,
  })
}
