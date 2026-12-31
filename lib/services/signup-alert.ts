// Server only: tells GlowDesk's own owner each time a new salon signs up,
// by a text to GlowDesk's support number and an email to the admin address.
// The text waits out quiet hours (9 PM to 8 AM Accra) and goes with the morning run; the email goes straight away.
import 'server-only'
import { adminDb } from '@/lib/firebase-admin'
import { sendEmail } from '@/lib/services/messaging'
import { sendOne, inQuietHours } from '@/lib/services/platform-messages'
import { SUPPORT_PHONE } from '@/lib/support'

type Signup = { tenantId: string; salon: string; ownerName: string; phone: string; email: string }

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })

const textFor = (s: { salon: string; ownerName: string; phone: string; at: string }) =>
  `GlowDesk: new salon signed up. ${s.salon}, owner ${s.ownerName || 'not given'}, ${s.phone || 'no phone'}, at ${when(s.at)}.`

const adminEmail = () => (process.env.SIGNUP_ALERT_EMAIL || process.env.SUPER_ADMIN_EMAIL || '').trim()

export async function alertOwnerOfSignup(s: Signup) {
  const at  = new Date().toISOString()
  const ref = adminDb.collection('platformSignupAlerts').doc(s.tenantId)
  await ref.set({ ...s, at, text: 'pending', email: 'pending' })

  // Email now
  const to = adminEmail()
  if (to) {
    const body = [
      'A new salon has signed up to GlowDesk.', '',
      `Salon: ${s.salon}`, `Owner: ${s.ownerName}`, `Phone: ${s.phone || 'not given'}`,
      `Email: ${s.email}`, `Signed up: ${when(at)} (Accra time)`, '',
      'You can see every salon in the GlowDesk admin under Salons.',
    ].join('\n')
    const r = await sendEmail(to, `New GlowDesk salon: ${s.salon}`, body).catch(e => ({ success: false, error: String(e) } as any))
    await ref.update({ email: r.success ? (r.mock ? 'no email setup' : 'sent') : `failed: ${r.error ?? ''}` })
  } else {
    await ref.update({ email: 'no admin email' })
  }

  // Text now, or with the morning run during quiet hours
  if (!process.env.MNOTIFY_API_KEY) { await ref.update({ text: 'texting off' }); return }
  if (inQuietHours()) return
  const r = await sendOne(SUPPORT_PHONE, textFor({ ...s, at }), { tenantId: s.tenantId, kind: 'signup_alert' })
  await ref.update({ text: r.success ? 'sent' : `failed: ${r.error ?? ''}` })
}

/** Morning run: one text listing the salons that signed up overnight. */
export async function sendPendingSignupTexts() {
  if (!process.env.MNOTIFY_API_KEY || inQuietHours()) return { sent: 0 }
  const snap = await adminDb.collection('platformSignupAlerts').where('text', '==', 'pending').get()
  if (snap.empty) return { sent: 0 }
  const rows = snap.docs.map(d => d.data() as any)
  const msg = rows.length === 1
    ? textFor(rows[0])
    : `GlowDesk: ${rows.length} new salons signed up overnight. ` +
      rows.slice(0, 4).map(r => `${r.salon} (${r.ownerName || 'no name'}, ${r.phone || 'no phone'})`).join('; ') +
      (rows.length > 4 ? `; and ${rows.length - 4} more in the admin.` : '.')
  const r = await sendOne(SUPPORT_PHONE, msg.slice(0, 480), { tenantId: null, kind: 'signup_alert' })
  if (r.success) await Promise.all(snap.docs.map(d => d.ref.update({ text: 'sent' })))
  return { sent: r.success ? rows.length : 0 }
}

/** Admin test: sends a sample alert to GlowDesk's own number and email. Saves nothing. */
export async function sendSignupAlertTest() {
  const sample = { salon: 'Sample Salon', ownerName: 'Ama Mensah', phone: '0240000000', at: new Date().toISOString() }
  const text = await sendOne(SUPPORT_PHONE, textFor(sample), { tenantId: null, kind: 'admin_test' })
  const to = adminEmail()
  const email = to
    ? await sendEmail(to, 'Test: new GlowDesk salon alert', `This is a test of the new salon alert.\n\n${textFor(sample)}`)
    : { success: false, error: 'No admin email set' }
  return { text, email }
}
