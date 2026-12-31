// The automatic texts GlowDesk sends to salon owners, with their default wording.
// The admin page can switch each one off and change its words (saved in platformConfig/notices).
// Words in {{double braces}} are filled in when the text goes out.

export type NoticeKind =
  | 'welcome'
  | 'trial_3d' | 'trial_today'
  | 'renewal_3d' | 'renewal_today' | 'renewal_grace'
  | 'payment_thanks' | 'topup_thanks'
  | 'sms_low' | 'sms_out'
  | 'payout_nudge' | 'quiet_14d'

export type NoticeDef = { kind: NoticeKind; label: string; when: string; text: string; vars: string[] }

export const NOTICE_DEFS: NoticeDef[] = [
  { kind: 'welcome',        label: 'Welcome',               when: 'When a salon signs up (or the next morning, if they join late at night)',
    text: 'Welcome to GlowDesk, {{name}}. Thank you for choosing us for {{salon}}. Need help getting set up? Call or WhatsApp us on 0557001326.', vars: ['name', 'salon'] },
  { kind: 'trial_3d',       label: 'Trial ending soon',     when: '3 days before a free trial ends',
    text: 'GlowDesk: your free trial ends on {{date}}. Pick a plan at {{link}} to keep your bookings and clients.', vars: ['date', 'link'] },
  { kind: 'trial_today',    label: 'Trial ends today',      when: 'On the day a free trial ends',
    text: 'GlowDesk: your free trial ends today. Pick a plan at {{link}} so {{salon}} keeps running.', vars: ['salon', 'link'] },
  { kind: 'renewal_3d',     label: 'Renewal coming up',     when: '3 days before a paid plan is due',
    text: 'GlowDesk: your {{plan}} plan is due for renewal on {{date}}. Renew at {{link}} to keep bookings and reminders running.', vars: ['plan', 'date', 'link'] },
  { kind: 'renewal_today',  label: 'Renewal due today',     when: 'On the day a paid plan is due',
    text: 'GlowDesk: your {{plan}} plan is due today. Renew at {{link}} to keep {{salon}} running without a break.', vars: ['plan', 'salon', 'link'] },
  { kind: 'renewal_grace',  label: 'Plan expired',          when: '2 days after the due date, the day before the account pauses',
    text: 'GlowDesk: your plan ended on {{date}} and your account pauses tomorrow. Renew now at {{link}} to keep your bookings.', vars: ['date', 'link'] },
  { kind: 'payment_thanks', label: 'Payment received',      when: 'Right after a plan payment',
    text: 'GlowDesk: thank you, we received GHS {{amount}} for your {{plan}} plan. You are covered until {{date}}.', vars: ['amount', 'plan', 'date'] },
  { kind: 'topup_thanks',   label: 'Text top up received',  when: 'Right after a text top up payment',
    text: 'GlowDesk: thank you, {{credits}} texts have been added to {{salon}}. Your reminders will keep going.', vars: ['credits', 'salon'] },
  { kind: 'sms_low',        label: 'Texts running low',     when: 'When a salon has used 80% of its monthly texts (once a month)',
    text: 'GlowDesk: you have used {{used}} of your {{bundle}} texts this month. Top up from your dashboard so reminders keep going.', vars: ['used', 'bundle'] },
  { kind: 'sms_out',        label: 'Texts used up',         when: 'When a salon runs out of texts (once a month)',
    text: 'GlowDesk: your texts for this month are used up. Confirmations still go out. Top up from your dashboard to restart birthday and offer texts.', vars: [] },
  { kind: 'payout_nudge',   label: 'Deposits not set up',   when: 'A paying salon with no payout account, 3 days after signing up (then monthly)',
    text: 'GlowDesk: connect your MoMo or bank in Settings so clients can pay a deposit when they book. It cuts no shows for {{salon}}.', vars: ['salon'] },
  { kind: 'quiet_14d',      label: 'Gone quiet',            when: 'No new bookings for 14 days (at most once a month)',
    text: 'GlowDesk: no new bookings for {{salon}} in 2 weeks. Share your booking link {{bookingLink}} on WhatsApp and Instagram to fill your chairs.', vars: ['salon', 'bookingLink'] },
]

export const NOTICE_KINDS = NOTICE_DEFS.map(d => d.kind)

export const SAMPLE_VARS: Record<string, string> = {
  name: 'Ama', salon: 'Glow Studio', plan: 'Starter', date: '30 Jan', link: 'app.glowdeskapp.online/pricing',
  amount: '150', credits: '500', used: '80', bundle: '100', bookingLink: 'app.glowdeskapp.online/book/glow-studio',
}

export function renderNotice(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? '')
}
