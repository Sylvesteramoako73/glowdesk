import { NextRequest, NextResponse } from 'next/server'
import { verifyAdminSession } from '@/lib/admin-auth'
import { adminDb } from '@/lib/firebase-admin'
import { sendAdminMessage, sendAdminTest, inQuietHours } from '@/lib/services/platform-messages'
import { SUPPORT_PHONE_LABEL } from '@/lib/support'
import { mnotifyKeyInfo, checkMnotifyKey } from '@/lib/services/messaging'

export const dynamic = 'force-dynamic'

/** Salons with their owner's number, and the latest texts GlowDesk sent. */
export async function GET() {
  if (!await verifyAdminSession()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const [tenants, settings, logs] = await Promise.all([
    adminDb.collection('tenants').get(),
    adminDb.collection('settings').get(),
    adminDb.collection('platformSmsLogs').orderBy('createdAt', 'desc').limit(50).get(),
  ])
  const settingsById = new Map(settings.docs.map(d => [d.id, d.data()]))
  const salons = tenants.docs.map(d => {
    const t = d.data(); const s = settingsById.get(d.id) ?? {}
    return {
      id: d.id,
      salon: String(s.salonName ?? t.name ?? ''),
      plan: String(t.plan ?? ''),
      status: String(t.subscriptionStatus ?? ''),
      phone: (s.phone ?? s.whatsappNumber ?? null) as string | null,
      optedOut: t.platformTextsOptOut === true,
    }
  }).sort((a, b) => a.salon.localeCompare(b.salon))

  return NextResponse.json({
    salons,
    logs: logs.docs.map(d => ({ id: d.id, ...d.data() })),
    texting: !!process.env.MNOTIFY_API_KEY,
    quietHours: inQuietHours(),
    testNumber: SUPPORT_PHONE_LABEL,
    keyInfo: mnotifyKeyInfo(),
  })
}

/** { mode: 'test', message? } goes only to GlowDesk's own number. { mode: 'send', tenantIds, message } goes to those salon owners. */
export async function POST(req: NextRequest) {
  if (!await verifyAdminSession()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!process.env.MNOTIFY_API_KEY) return NextResponse.json({ error: 'Texting is not switched on' }, { status: 503 })

  const body = await req.json().catch(() => ({}))
  const message = String(body.message ?? '').trim()

  if (body.mode === 'check') return NextResponse.json(await checkMnotifyKey())

  if (body.mode === 'signup_test') {
    const { sendSignupAlertTest } = await import('@/lib/services/signup-alert')
    const r = await sendSignupAlertTest()
    return NextResponse.json({
      text:  { ok: r.text.success,  error: r.text.error ?? null },
      email: { ok: r.email.success, mock: (r.email as any).mock === true, error: (r.email as any).error ?? null },
    })
  }

  if (body.mode === 'test') {
    const r = await sendAdminTest(message || undefined)
    return NextResponse.json({ ok: r.success, error: r.error ?? null }, { status: r.success ? 200 : 502 })
  }

  if (body.mode === 'send') {
    const ids = Array.isArray(body.tenantIds) ? body.tenantIds.map(String).slice(0, 500) : []
    if (!ids.length) return NextResponse.json({ error: 'Pick at least one salon' }, { status: 400 })
    if (message.length < 5) return NextResponse.json({ error: 'Write a message first' }, { status: 400 })
    if (inQuietHours()) return NextResponse.json({ error: 'It is quiet hours in Ghana (9 PM to 8 AM). Send after 8 AM, or send a test to your own number.' }, { status: 409 })
    const r = await sendAdminMessage(ids, message)
    return NextResponse.json({ ok: true, ...r })
  }

  return NextResponse.json({ error: 'Unknown request' }, { status: 400 })
}
