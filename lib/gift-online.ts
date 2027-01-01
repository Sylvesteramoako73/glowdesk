// Gift cards bought on a salon's public page. The money goes straight to the salon's Paystack
// subaccount (like deposits), and the card is made once the payment is checked with Paystack.
import { adminDb } from '@/lib/firebase-admin'
import { verifyPayment } from '@/lib/services/paystack'
import { sendMessage } from '@/lib/services/messaging'

export const GIFT_MIN = 50
export const GIFT_MAX = 5000
export const GIFT_PRESETS = [100, 200, 300, 500]

function code() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
  return `GIFT-${seg()}-${seg()}`
}

export type GiftResult =
  | { ok: true; code: string; valueGHS: number; recipientName: string }
  | { ok: false; error: string }

/** Checks the payment with Paystack and makes the gift card once. Safe to call more than once. */
export async function completeGiftPurchase(reference: string, expectedTenantId?: string): Promise<GiftResult> {
  const existing = await adminDb.collection('giftPurchases').doc(reference).get()
  if (existing.exists && existing.data()?.code) {
    const d = existing.data()!
    if (expectedTenantId && d.tenantId !== expectedTenantId) return { ok: false, error: 'Payment could not be verified.' }
    return { ok: true, code: d.code, valueGHS: d.valueGHS, recipientName: d.recipientName }
  }

  const v = await verifyPayment(reference)
  const m = v.metadata ?? {}
  const tenantId = String(m.tenantId ?? '')
  const valueGHS = Number(m.valueGHS)
  if (!v.success || !v.paid || (v.currency ?? 'GHS') !== 'GHS' || m.type !== 'gift_card' || !tenantId ||
      (expectedTenantId && tenantId !== expectedTenantId) || !(valueGHS > 0) || valueGHS > v.amount + 0.01) {
    return { ok: false, error: 'Payment could not be verified. Please contact the salon.' }
  }
  const settings = (await adminDb.collection('settings').doc(tenantId).get()).data() ?? {}
  if (!v.subaccountCode || v.subaccountCode !== settings.paystackSubaccountCode) {
    console.error('[gift] payment not split to this salon', reference, v.subaccountCode)
    return { ok: false, error: 'Payment could not be verified. Please contact the salon.' }
  }

  const buyerName     = String(m.buyerName ?? '').slice(0, 100)
  const buyerPhone    = String(m.buyerPhone ?? '').slice(0, 20)
  const recipientName = String(m.recipientName ?? '').slice(0, 100) || buyerName
  const recipientPhone = String(m.recipientPhone ?? '').slice(0, 20)
  const message       = String(m.message ?? '').slice(0, 300)
  const giftCode      = code()
  const now           = new Date().toISOString()

  // Claim the payment first, so two calls can never make two cards
  const claim = adminDb.collection('giftPurchases').doc(reference)
  try {
    await claim.create({ tenantId, valueGHS, recipientName, code: giftCode, createdAt: now, paidGHS: v.amount })
  } catch {
    const d = (await claim.get()).data()
    return d?.code ? { ok: true, code: d.code, valueGHS: d.valueGHS, recipientName: d.recipientName } : { ok: false, error: 'Please try again.' }
  }

  const cardRef = adminDb.collection('giftCards').doc()
  await cardRef.set({
    tenantId, code: giftCode, initialValue: valueGHS, balance: valueGHS,
    issuedTo: recipientName, issuedBy: `Bought online by ${buyerName}`,
    note: message || null, expiresAt: null, isActive: true, createdAt: now, transactions: [],
    source: 'online', buyerName, buyerPhone, recipientPhone: recipientPhone || null, paystackRef: reference,
  })
  await claim.update({ giftCardId: cardRef.id }).catch(() => {})

  await adminDb.collection('notifications').add({
    tenantId, read: false, createdAt: now, type: 'gift_card_sold',
    title: 'Gift card sold online',
    body: `${buyerName} bought a GHS ${valueGHS.toFixed(2)} gift card for ${recipientName}`,
    link: '/gift-cards',
  }).catch(() => {})

  const salonName = String(settings.salonName || 'the salon')
  const amount = `GHS ${valueGHS.toFixed(2)}`
  const meta = { tenantId, kind: 'gift_card', transactional: true }
  if (recipientPhone && recipientPhone.replace(/\D/g, '') !== buyerPhone.replace(/\D/g, '')) {
    sendMessage('sms', recipientPhone,
      `Hi ${recipientName}, ${buyerName} sent you a ${amount} gift card for ${salonName}. Your code is ${giftCode}. Show it at the salon when you visit.${message ? ` Message: ${message}` : ''}`,
      undefined, meta).catch(() => {})
  }
  if (buyerPhone) {
    sendMessage('sms', buyerPhone,
      `Thank you, ${buyerName}. Your ${amount} gift card for ${recipientName} at ${salonName} is ready. Code: ${giftCode}.`,
      undefined, meta).catch(() => {})
  }

  return { ok: true, code: giftCode, valueGHS, recipientName }
}
