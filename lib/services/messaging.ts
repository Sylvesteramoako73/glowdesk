type Channel = 'sms' | 'whatsapp' | 'email'

interface SendResult {
  success: boolean
  messageId?: string
  error?: string
  mock?: boolean
}

// ── Template variable substitution ───────────────────────────────────────────

export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`)
}

// ── SMS via mNotify (Ghana), Twilio as a fallback ──────────────────────────────
// GlowDesk sends every salon's texts from its own mNotify account under one sender name
// (MNOTIFY_SENDER_ID, default "GlowDesk"); each text starts with the salon's name.

/** The mNotify key with any spaces, line breaks or quote marks from pasting taken off. */
export function mnotifyKey() {
  return (process.env.MNOTIFY_API_KEY ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim()
}

/** Safe facts about the saved key for the admin page: never the key itself. */
export function mnotifyKeyInfo() {
  const raw = process.env.MNOTIFY_API_KEY ?? ''
  const k = mnotifyKey()
  return { set: !!raw, length: k.length, hadExtraCharacters: raw.length !== k.length }
}

/** Asks mNotify for the text balance with the saved key. Sends nothing. Never returns the key. */
export async function checkMnotifyKey() {
  const key = mnotifyKey()
  if (!key) return { ok: false, reason: 'No key saved' }
  try {
    const res  = await fetch(`https://api.mnotify.com/api/balance/sms?key=${encodeURIComponent(key)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
    const data = await res.json().catch(() => null) as any
    if (res.ok && (data?.status === 'success' || data?.balance !== undefined)) return { ok: true, balance: data?.balance ?? null, bonus: data?.bonus ?? null }
    return { ok: false, reason: `${data?.message ?? 'refused'}${data?.code ? ` (code ${data.code})` : ''} [HTTP ${res.status}]` }
  } catch (err: any) {
    return { ok: false, reason: err.name === 'TimeoutError' ? 'mNotify timed out' : err.message }
  }
}

async function sendSMSViaMnotify(to: string, body: string): Promise<SendResult & { credits?: number }> {
  const key    = mnotifyKey()
  const sender = (process.env.MNOTIFY_SENDER_ID || 'Glow Desk').slice(0, 11)
  try {
    const res = await fetch(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(key)}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body:    JSON.stringify({ recipient: [normalizeLocalPhone(to)], sender, message: body, is_schedule: false, schedule_date: '' }),
      signal:  AbortSignal.timeout(10000),
    })
    const data = await res.json().catch(() => null) as any
    if (res.status === 401 || res.status === 403) {
      // Keep mNotify's own reason from the newer system, so the log says exactly why it refused.
      const v2 = `${data?.message ?? 'refused'}${data?.code ? ` (code ${data.code})` : ''} [HTTP ${res.status}]`
      const v1 = await sendSMSViaMnotifyV1(key, sender, to, body)
      return v1.success ? v1 : { success: false, error: `mNotify said: ${v2}. Older system: ${v1.error}` }
    }
    if (!res.ok || data?.status !== 'success') {
      return { success: false, error: data?.message ?? `mNotify error ${res.status}` }
    }
    return { success: true, messageId: data?.summary?._id, credits: Number(data?.summary?.credit_used ?? 0) || undefined }
  } catch (err: any) {
    return { success: false, error: err.name === 'TimeoutError' ? 'mNotify timed out' : err.message }
  }
}

/** mNotify's older API, for keys made before their v2 API. */
async function sendSMSViaMnotifyV1(key: string, sender: string, to: string, body: string): Promise<SendResult & { credits?: number }> {
  try {
    const q = new URLSearchParams({ key, to: normalizeLocalPhone(to), msg: body, sender_id: sender })
    const res  = await fetch(`https://apps.mnotify.net/smsapi?${q}`, { signal: AbortSignal.timeout(10000) })
    const data = await res.json().catch(() => null) as any
    if (String(data?.code) === '1000') return { success: true }
    return { success: false, error: `mNotify: ${data?.message ?? `error ${res.status}`} (check the API key)` }
  } catch (err: any) {
    return { success: false, error: err.name === 'TimeoutError' ? 'mNotify timed out' : err.message }
  }
}

export async function sendSMS(to: string, body: string): Promise<SendResult & { credits?: number }> {
  if (process.env.MNOTIFY_API_KEY) return sendSMSViaMnotify(to, body)

  const sid   = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  const from  = process.env.TWILIO_FROM_SMS

  if (!sid || !token || !from) {
    console.log(`[SMS MOCK → ${to}]\n${body}\n`)
    return { success: true, mock: true }
  }

  try {
    const twilio = (await import('twilio')).default
    const client = twilio(sid, token)
    const msg = await client.messages.create({ to, from, body })
    return { success: true, messageId: msg.sid }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
}

/** 024xxxxxxx stays local for mNotify; +233 / 233 numbers become 0xxxxxxxxx. */
export function normalizeLocalPhone(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.startsWith('233') && d.length === 12) return '0' + d.slice(3)
  return d
}

// ── Phone number normalisation ────────────────────────────────────────────────
// Converts local Ghanaian format (0XX…) to international (233XX…).
// Strips all non-digits then applies country-code logic.
function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0') && digits.length === 10) return '233' + digits.slice(1)
  if (digits.startsWith('233')) return digits
  return digits
}

// ── WhatsApp via Railway (Baileys) ────────────────────────────────────────────

async function sendWhatsAppViaRailway(to: string, body: string): Promise<SendResult> {
  const baseUrl   = process.env.RAILWAY_WHATSAPP_URL
  const sessionId = process.env.RAILWAY_WHATSAPP_SESSION ?? 'default'
  if (!baseUrl) return { success: false, error: 'RAILWAY_WHATSAPP_URL not set' }

  try {
    const res = await fetch(`${baseUrl}/api/whatsapp/send`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, number: normalizePhone(to), message: body }),
      signal:  AbortSignal.timeout(8000),
    })
    const data = await res.json() as any
    if (!res.ok || !data.ok) return { success: false, error: data.error ?? 'Railway WA error' }
    return { success: true }
  } catch (err: any) {
    const msg = err.name === 'TimeoutError' ? 'WhatsApp service timed out — check Railway connection' : err.message
    return { success: false, error: msg }
  }
}

// ── WhatsApp via Meta Cloud API ───────────────────────────────────────────────

async function sendWhatsApp(to: string, body: string): Promise<SendResult> {
  // Prefer Railway (Baileys) if configured
  if (process.env.RAILWAY_WHATSAPP_URL) {
    return sendWhatsAppViaRailway(to, body)
  }

  const phoneNumberId = process.env.META_WHATSAPP_PHONE_NUMBER_ID
  const accessToken   = process.env.META_WHATSAPP_ACCESS_TOKEN

  // Fallback to Twilio if Meta not configured
  if (!phoneNumberId || !accessToken) {
    const sid   = process.env.TWILIO_ACCOUNT_SID
    const token = process.env.TWILIO_AUTH_TOKEN
    const from  = process.env.TWILIO_FROM_WHATSAPP ?? 'whatsapp:+14155238886'
    if (!sid || !token) {
      console.log(`[WHATSAPP MOCK → ${to}]\n${body}\n`)
      return { success: true, mock: true }
    }
    const twilio = (await import('twilio')).default
    const client = twilio(sid, token)
    const toWa   = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
    const msg    = await client.messages.create({ to: toWa, from, body })
    return { success: true, messageId: msg.sid }
  }

  // Strip leading + and spaces — Meta requires plain E.164 digits
  const toNumber = to.replace(/^\+/, '').replace(/\D/g, '')

  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${phoneNumberId}/messages`, {
      method:  'POST',
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to:   toNumber,
        type: 'text',
        text: { body },
      }),
    })
    const data = await res.json() as any
    if (!res.ok) return { success: false, error: data.error?.message ?? 'Meta API error' }
    return { success: true, messageId: data.messages?.[0]?.id }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
}

// ── Email via Resend ──────────────────────────────────────────────────────────

function bookingEmailHtml(opts: {
  clientName: string
  services: string
  date: string
  time: string
  salonName: string
  salonPhone?: string
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#0d9488,#14b8a6);padding:32px 40px;text-align:center;">
            <p style="margin:0;font-size:22px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">✨ GlowDesk</p>
            <p style="margin:8px 0 0;font-size:14px;color:rgba(255,255,255,0.8);">Booking Confirmation</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:36px 40px;">
            <p style="margin:0 0 8px;font-size:16px;color:#374151;">Hi <strong>${opts.clientName}</strong>,</p>
            <p style="margin:0 0 28px;font-size:14px;color:#6b7280;line-height:1.6;">Your booking request has been received. We'll confirm it shortly.</p>

            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:12px;padding:20px;border:1px solid #e5e7eb;">
              <tr>
                <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">
                  <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Service</p>
                  <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${opts.services}</p>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">
                  <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Date</p>
                  <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${opts.date}</p>
                </td>
              </tr>
              <tr>
                <td style="padding:8px 0;">
                  <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;color:#9ca3af;font-weight:600;">Time</p>
                  <p style="margin:4px 0 0;font-size:15px;color:#111827;font-weight:600;">${opts.time}</p>
                </td>
              </tr>
            </table>

            <p style="margin:24px 0 0;font-size:14px;color:#6b7280;line-height:1.6;">Questions? Contact <strong>${opts.salonName}</strong>${opts.salonPhone ? ` at <a href="tel:${opts.salonPhone}" style="color:#0d9488;">${opts.salonPhone}</a>` : ''}.</p>
          </td>
        </tr>
        <!-- Footer -->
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
}

export async function sendEmail(to: string, subject: string, body: string, htmlOpts?: Parameters<typeof bookingEmailHtml>[0]): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY
  const from   = process.env.RESEND_FROM ?? 'GlowDesk <bookings@glowdeskapp.online>'

  if (!apiKey) {
    console.log(`[EMAIL MOCK → ${to}]\nSubject: ${subject}\n${body}\n`)
    return { success: true, mock: true }
  }

  try {
    const { Resend } = await import('resend')
    const resend = new Resend(apiKey)
    const html   = htmlOpts ? bookingEmailHtml(htmlOpts) : `<pre style="font-family:sans-serif">${body.replace(/\n/g, '<br>')}</pre>`
    const { data, error } = await resend.emails.send({ from, to, subject, html, text: body })
    if (error) return { success: false, error: error.message }
    return { success: true, messageId: data?.id }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
}

// ── Unified send function ─────────────────────────────────────────────────────

export type SendMeta = {
  tenantId?:      string | null
  kind?:          string          // automation trigger, 'booking_confirmation', 'test'
  clientId?:      string | null
  transactional?: boolean         // confirmations may go out any time; others respect quiet hours
}

const QUIET_START = 21   // 9 PM Ghana time
const QUIET_END   = 8    // 8 AM

function accraHour() {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Accra' }).format(new Date()))
}

/** SMS sends cost money, so they are checked, counted per salon and logged. */
async function guardedSMS(recipient: string, message: string, meta: SendMeta): Promise<SendResult> {
  const { adminDb } = await import('@/lib/firebase-admin')
  const tenantId = meta.tenantId ?? null
  let text       = message.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ \t]+\n/g, '\n').trim()

  const log = async (status: string, extra: Record<string, unknown> = {}) => {
    await adminDb.collection('smsLogs').add({
      tenantId, kind: meta.kind ?? null, clientId: meta.clientId ?? null,
      toLast4: recipient.replace(/\D/g, '').slice(-4), chars: text.length,
      status, createdAt: new Date().toISOString(), ...extra,
    }).catch(() => {})
  }

  if (!meta.transactional) {
    const h = accraHour()
    if (h >= QUIET_START || h < QUIET_END) { await log('skipped_quiet_hours'); return { success: false, error: 'Quiet hours' } }
  }

  if (tenantId) {
    const [settingsSnap, tenantSnap, clientSnap] = await Promise.all([
      adminDb.collection('settings').doc(tenantId).get(),
      adminDb.collection('tenants').doc(tenantId).get(),
      meta.clientId ? adminDb.collection('clients').doc(meta.clientId).get() : Promise.resolve(null),
    ])
    if (clientSnap?.exists && clientSnap.data()?.smsOptOut === true) {
      await log('skipped_opted_out'); return { success: false, error: 'Client opted out of texts' }
    }
    const salonName = String(settingsSnap.data()?.salonName || tenantSnap.data()?.name || '').trim()
    if (salonName && !text.toLowerCase().startsWith(salonName.toLowerCase())) text = `${salonName}: ${text}`
  }

  // Credits: monthly bundle first, then top ups; when both run out only essential texts go
  let reserved: { source: 'bundle' | 'topup' | 'overage'; month: string } | null = null
  const needed = Math.max(1, text.length <= 160 ? 1 : Math.ceil(text.length / 153))
  if (tenantId && process.env.MNOTIFY_API_KEY) {
    const { reserveCredits } = await import('@/lib/sms-credits')
    const r = await reserveCredits(tenantId, meta.kind, needed)
    if (!r.ok) { await log('skipped_no_credits'); return { success: false, error: r.reason } }
    reserved = { source: r.source, month: r.month }
  }

  const result = await sendSMS(recipient, text)
  if (reserved && tenantId && !result.success) {
    const { refundCredits } = await import('@/lib/sms-credits')
    await refundCredits(tenantId, reserved.month, reserved.source, needed)
  }
  await log(result.success ? (result.mock ? 'mock' : 'sent') : 'failed', {
    credits: (result as any).credits ?? needed, source: reserved?.source ?? null, provider: process.env.MNOTIFY_API_KEY ? 'mnotify' : 'twilio', error: result.error ?? null,
  })
  return result
}

export async function sendMessage(
  channel: Channel,
  recipient: string,
  message: string,
  subject?: string,
  meta: SendMeta = {},
): Promise<SendResult> {
  switch (channel) {
    case 'sms':       return guardedSMS(recipient, message, meta)
    case 'whatsapp':  return sendWhatsApp(recipient, message)
    case 'email':     return sendEmail(recipient, subject ?? 'Appointment Update', message)
    default:          return { success: false, error: `Unknown channel: ${channel}` }
  }
}
