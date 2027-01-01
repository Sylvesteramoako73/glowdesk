import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { rateLimit } from '@/lib/rate-limit'
import { sendMessage } from '@/lib/services/messaging'
import { verifyPayment } from '@/lib/services/paystack'
import { z } from 'zod'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const BookSchema = z.object({
  tenantId:      z.string().min(1).max(128),
  serviceIds:    z.array(z.string().min(1).max(128)).min(1).max(10),
  staffId:       z.string().min(1).max(128),
  locationId:    z.string().max(128).optional().nullable(),
  date:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime:     z.string().regex(/^\d{2}:\d{2}$/),
  name:          z.string().min(1).max(100).trim(),
  phone:         z.string().min(7).max(20).regex(/^[\d\s\+\-\(\)]+$/),
  email:         z.string().email().max(200).optional().or(z.literal('')),
  notes:         z.string().max(500).optional(),
  depositPaid:   z.boolean().optional(),
  depositAmount: z.number().min(0).optional(),
  paystackRef:   z.string().max(200).optional().nullable(),
  bookingRef:    z.string().max(100).optional(),
})

function escapeHtml(v: string) {
  return v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

/** True when this stylist already has a pending or confirmed visit that overlaps this time. */
async function staffHasClash(staffId: string, date: string, startTime: string, duration: number) {
  const snap = await adminDb.collection('appointments')
    .where('staffId', '==', staffId)
    .where('date',    '==', date)
    .where('status',  'in', ['pending', 'confirmed'])
    .get()
  const [sh, sm] = startTime.split(':').map(Number)
  const newStart = sh * 60 + sm
  const newEnd   = newStart + duration
  return snap.docs.some(doc => {
    const a = doc.data()
    const [ah, am] = String(a.startTime ?? '00:00').split(':').map(Number)
    const aStart   = ah * 60 + am
    const aEnd     = aStart + (Number(a.duration) || 0)
    return newStart < aEnd && newEnd > aStart
  })
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const { allowed } = rateLimit(`book:${ip}`, 5, 60_000)
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })

  try {
    const body   = await req.json()
    const parsed = BookSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0]?.message ?? 'Invalid input' }, { status: 400, headers: CORS })
    }
    const { tenantId, serviceIds, staffId, locationId, date, startTime, name, phone, email, notes,
            depositPaid, paystackRef, bookingRef } = parsed.data

    // Idempotency — if Paystack succeeded but the network dropped, return the existing booking
    if (bookingRef) {
      const existing = await adminDb.collection('appointments')
        .where('bookingRef', '==', bookingRef).limit(1).get()
      if (!existing.empty) {
        return NextResponse.json({ id: existing.docs[0].id }, { headers: CORS })
      }
    }

    // The salon must exist
    const tenantDoc = await adminDb.collection('tenants').doc(tenantId).get()
    if (!tenantDoc.exists) {
      return NextResponse.json({ error: 'Salon not found' }, { status: 404, headers: CORS })
    }

    // Fetch services, and only accept this salon's own active services
    const serviceSnaps = await Promise.all(
      serviceIds.map((id: string) => adminDb.collection('services').doc(id).get())
    )
    if (serviceSnaps.some(s => !s.exists || s.data()?.tenantId !== tenantId || s.data()?.isActive === false)) {
      return NextResponse.json({ error: 'One of the selected services is not available.' }, { status: 400, headers: CORS })
    }
    const services = serviceSnaps.map(s => ({
      serviceId: s.id, name: s.data()?.name ?? '', price: s.data()?.price ?? 0, duration: s.data()?.duration ?? 0,
    }))

    const totalPrice = services.reduce((s, sv) => s + sv.price, 0)
    const duration   = services.reduce((s, sv) => s + sv.duration, 0)

    // Resolve staff, only from this salon
    let resolvedStaffId = staffId
    let staffName       = 'Any Available'
    if (staffId && staffId !== 'any') {
      const staffDoc = await adminDb.collection('staff').doc(staffId).get()
      if (!staffDoc.exists || staffDoc.data()?.tenantId !== tenantId) {
        return NextResponse.json({ error: 'That stylist is not available.' }, { status: 400, headers: CORS })
      }
      staffName      = staffDoc.data()?.name ?? 'Staff'
    } else {
      const staffSnap = await adminDb.collection('staff')
        .where('tenantId', '==', tenantId)
        .where('isActive', '==', true)
        .get()
      const inBranch  = staffSnap.docs.filter(d => !locationId || !d.data().locationId || d.data().locationId === locationId)
      const available = inBranch.filter(d => d.data().isAvailable)
      // Pick the first stylist who is free at this time, so "any stylist" never clashes when someone is free
      const ordered   = [...available, ...inBranch.filter(d => !d.data().isAvailable)]
      let picked      = ordered[0]
      for (const d of ordered) {
        if (!(await staffHasClash(d.id, date, startTime, duration))) { picked = d; break }
      }
      resolvedStaffId = picked?.id ?? ''
      staffName       = picked?.data()?.name ?? 'Staff'
    }

    // Verify the deposit with Paystack. The amount, salon and reference all come from Paystack,
    // never from the browser, and each payment can only be used for one booking.
    let depositVerified = 0
    let depositSplitToSalon = false
    if (depositPaid || paystackRef) {
      if (!paystackRef) {
        return NextResponse.json({ error: 'Deposit payment reference is missing.' }, { status: 400, headers: CORS })
      }
      const v = await verifyPayment(paystackRef)
      const metaTenant  = String(v.metadata?.tenantId ?? '')
      // The deposit part (what comes off the bill) is set by the server when the payment starts;
      // the client also paid Paystack's fee on top of it
      const metaDeposit = Number(v.metadata?.depositGHS)
      const depositPart = Number.isFinite(metaDeposit) && metaDeposit > 0 ? metaDeposit : v.amount
      const okPayment =
        v.success && v.paid &&
        (v.currency ?? 'GHS') === 'GHS' &&
        metaTenant === tenantId &&
        depositPart > 0 &&
        depositPart <= v.amount + 0.01 &&
        depositPart <= totalPrice + 0.01
      if (!okPayment) {
        console.error('[book] deposit rejected', paystackRef, { success: v.success, paid: v.paid, amount: v.amount, metaTenant })
        return NextResponse.json(
          { error: 'Deposit payment could not be verified. Please contact the salon.' },
          { status: 402, headers: CORS }
        )
      }
      // Claim the reference once; a second booking with the same payment is refused
      try {
        await adminDb.collection('depositPayments').doc(paystackRef).create({
          tenantId, amountGHS: depositPart, paidGHS: v.amount, bookingRef: bookingRef ?? null, createdAt: new Date().toISOString(),
        })
      } catch {
        if (bookingRef) {
          const existing = await adminDb.collection('appointments')
            .where('bookingRef', '==', bookingRef).limit(1).get()
          if (!existing.empty) return NextResponse.json({ id: existing.docs[0].id }, { headers: CORS })
        }
        return NextResponse.json({ error: 'This deposit payment has already been used.' }, { status: 409, headers: CORS })
      }
      depositVerified = depositPart
      const salonSettings = (await adminDb.collection('settings').doc(tenantId).get()).data() ?? {}
      depositSplitToSalon = !!v.subaccountCode && v.subaccountCode === salonSettings.paystackSubaccountCode
      if (v.subaccountCode && !depositSplitToSalon) {
        // The payment was split to some other account: the money never reached GlowDesk, so never pay it out again
        console.error('[book] deposit split to an unexpected subaccount', paystackRef, v.subaccountCode)
        await adminDb.collection('depositPayments').doc(paystackRef).update({ flagged: 'unexpected_subaccount' }).catch(() => {})
        return NextResponse.json(
          { error: 'Deposit payment could not be verified. Please contact the salon.' },
          { status: 402, headers: CORS }
        )
      }
      await adminDb.collection('depositPayments').doc(paystackRef).update({
        settledVia: depositSplitToSalon ? 'subaccount' : 'transfer',
        subaccountCode: v.subaccountCode ?? null,
      }).catch(() => {})
    }

    // Double-booking check — query same staff + date, check overlap in memory
    if (resolvedStaffId) {
      const conflict = await staffHasClash(resolvedStaffId, date, startTime, duration)

      if (conflict) {
        return NextResponse.json(
          { error: 'This time slot is no longer available. Please choose a different time.' },
          { status: 409, headers: CORS },
        )
      }
    }

    // Compute end time
    const [h, m]  = startTime.split(':').map(Number)
    const endMin  = h * 60 + m + duration
    const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`
    const now     = new Date().toISOString()

    const ref = adminDb.collection('appointments').doc()
    await ref.set({
      tenantId,
      clientId:      '',
      clientName:    name,
      clientPhone:   phone,
      staffId:       resolvedStaffId,
      staffName,
      locationId:    locationId ?? null,
      roomId: null,  roomName: null,
      date, startTime, endTime, duration,
      totalPrice,
      status:        'pending',
      paymentStatus: depositVerified > 0 ? 'partial' : 'pending',
      notes:         notes || null,
      services,
      isOnlineBooking: true,
      bookerEmail:   email  || null,
      depositPaid:   depositVerified > 0,
      depositAmount: depositVerified,
      depositSettledVia: depositVerified > 0 ? (depositSplitToSalon ? 'subaccount' : 'transfer') : null,
      paystackRef:   paystackRef   ?? null,
      bookingRef:    bookingRef    ?? null,
      createdAt: now, updatedAt: now,
    })

    // Deposit routing. Split payments already settled to the salon's subaccount; only the older
    // MoMo transfer setup needs GlowDesk to send the money on, and never more than was paid.
    if (depositVerified > 0 && paystackRef && !depositSplitToSalon) {
      adminDb.collection('settings').doc(tenantId).get().then(async settingsDoc => {
        const recipientCode = settingsDoc.data()?.paystackRecipientCode
        if (recipientCode) {
          const { initiateTransfer } = await import('@/lib/services/paystack')
          const t = await initiateTransfer({
            amountGHS:     depositVerified,
            recipientCode,
            reason:        `Deposit for ${name} booking`,
            reference:     `dep_${paystackRef}`,
          })
          await adminDb.collection('depositPayments').doc(paystackRef).update({
            appointmentId: ref.id, transferOk: t.success, transferError: t.error ?? null,
          }).catch(() => {})
        }
      }).catch(e => console.error('[momo-transfer]', e))
    }

    // Written directly so the notification reaches this salon (the visitor has no session)
    await adminDb.collection('notifications').add({
      tenantId,
      read:      false,
      createdAt: new Date().toISOString(),
      type:  'booking_request',
      title: 'New Booking Request',
      body:  `${name} requested ${services.map(s => s.name).join(', ')} on ${date} at ${startTime}`,
      link:  '/appointments',
    })

    const [hFmt, mFmt] = startTime.split(':').map(Number)
    const ampm   = hFmt >= 12 ? 'PM' : 'AM'
    const hour   = hFmt % 12 || 12
    const timeStr = `${hour}:${String(mFmt).padStart(2, '0')} ${ampm}`
    const svcNames = services.map(s => s.name).join(', ')

    // SMS confirmation (fire-and-forget)
    sendMessage(
      'sms',
      phone,
      `Hi ${name}, we have your booking request for ${svcNames} on ${date} at ${timeStr}. We will confirm shortly. Thank you.`,
      undefined,
      { tenantId, kind: 'booking_confirmation', transactional: true },
    ).then(result => {
      if (!result.success && !result.mock) {
        console.error(`[book] SMS to ${phone} failed:`, result.error)
      }
    })

    // Email confirmation (fire-and-forget, only when email provided)
    if (email) {
      ;(async () => {
        const apiKey = process.env.RESEND_API_KEY
        const from   = process.env.RESEND_FROM ?? 'GlowDesk <bookings@glowdeskapp.online>'

        // Fetch salon name + phone for the email
        const settingsDoc = tenantId
          ? await adminDb.collection('settings').doc(tenantId).get().catch(() => null)
          : null
        const salonName  = settingsDoc?.data()?.salonName ?? 'the salon'
        const salonPhone = settingsDoc?.data()?.phone ?? ''

        const subject = `Booking Confirmation — ${svcNames}`
        const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#0d9488,#14b8a6);padding:32px 40px;text-align:center;">
            <p style="margin:0;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">GlowDesk</p>
            <p style="margin:8px 0 0;font-size:14px;color:rgba(255,255,255,0.8);">Booking Confirmation</p>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 40px;">
            <p style="margin:0 0 8px;font-size:16px;color:#374151;">Hi <strong>${escapeHtml(name)}</strong>,</p>
            <p style="margin:0 0 28px;font-size:14px;color:#6b7280;line-height:1.6;">Your booking request has been received. We'll confirm it shortly.</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:12px;padding:20px;border:1px solid #e5e7eb;">
              <tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">
                <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Service</p>
                <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${svcNames}</p>
              </td></tr>
              <tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">
                <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Date</p>
                <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${date}</p>
              </td></tr>
              <tr><td style="padding:8px 0;">
                <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Time</p>
                <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${timeStr}</p>
              </td></tr>
            </table>
            <p style="margin:24px 0 0;font-size:14px;color:#6b7280;line-height:1.6;">Questions? Contact <strong>${salonName}</strong>${salonPhone ? ` at <a href="tel:${salonPhone}" style="color:#0d9488;">${salonPhone}</a>` : ''}.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:20px 40px;background:#f9fafb;border-top:1px solid #f3f4f6;text-align:center;">
            <p style="margin:0;font-size:12px;color:#9ca3af;">Powered by <a href="https://glowdeskapp.online" style="color:#0d9488;text-decoration:none;">GlowDesk</a></p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

        if (!apiKey) {
          console.log(`[EMAIL MOCK → ${email}] Subject: ${subject}`)
          return
        }
        const { Resend } = await import('resend')
        const resend = new Resend(apiKey)
        resend.emails.send({ from, to: email, subject, html })
          .catch(e => console.error('[book] email failed:', e))
      })()
    }

    return NextResponse.json({ id: ref.id }, { headers: CORS })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500, headers: CORS })
  }
}
