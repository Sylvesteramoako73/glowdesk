'use server'
import { revalidatePath } from 'next/cache'
import { adminDb } from '@/lib/firebase-admin'
import { getTenantId, getSessionUser } from '@/lib/auth'
import { DEFAULT_WORKING_HOURS } from '@/lib/types'
import type { SalonSettings } from '@/lib/types'
export type { DayHours, WorkingHours, SalonSettings, MomoNetwork } from '@/lib/types'

const DEFAULTS = {
  salonName:      '',
  tagline:        '',
  phone:          '',
  whatsappNumber: '',
  address:        '',
  email:          '',
  depositPct:     30,
  workingHours:   DEFAULT_WORKING_HOURS,
}

export async function getSalonSettings(): Promise<SalonSettings> {
  const tenantId = await getTenantId()
  if (!tenantId) return DEFAULTS
  const doc = await adminDb.collection('settings').doc(tenantId).get()
  return { ...DEFAULTS, ...(doc.data() ?? {}) }
}

// Payout fields can only be changed through the payout actions below, never through general settings
const PAYOUT_KEYS = /^(paystack|payout|settlement)/

export async function updateSalonSettings(data: Partial<SalonSettings>): Promise<void> {
  const user = await getSessionUser()
  if (!user?.tenantId) return
  if (user.role === 'staff') throw new Error('Only owners and managers can change salon settings')
  const clean = Object.fromEntries(Object.entries(data ?? {}).filter(([k]) => !PAYOUT_KEYS.test(k) && k !== 'tenantId'))
  await adminDb.collection('settings').doc(user.tenantId).set(clean, { merge: true })
  revalidatePath('/settings')
}

/** Shown to the owner next to the deposit settings. */
export async function getDepositSplit(): Promise<{ platformPercent: number; feePercent: number }> {
  const { depositPlatformPercentServer, paystackFeePercentServer } = await import('@/lib/deposit-config')
  return { platformPercent: depositPlatformPercentServer(), feePercent: paystackFeePercentServer() }
}

async function requireOwnerTenant() {
  const user = await getSessionUser()
  if (!user?.tenantId || user.role !== 'owner') throw new Error('Only the salon owner can change where deposits are paid')
  return user.tenantId
}

/** Banks and mobile money networks a salon can receive deposits into. */
export async function getSettlementBanks() {
  await requireOwnerTenant()
  const { listGhanaSettlementBanks } = await import('@/lib/services/paystack')
  return listGhanaSettlementBanks()
}

/** Shows the owner the registered name before they save, where Paystack can look it up. */
export async function checkSettlementAccount(data: { bankCode: string; accountNumber: string }) {
  await requireOwnerTenant()
  const accountNumber = data.accountNumber.replace(/\s/g, '')
  if (!/^\d{6,20}$/.test(accountNumber)) return { name: null, error: 'Enter a valid account or MoMo number' }
  const { resolveAccountName } = await import('@/lib/services/paystack')
  return { name: await resolveAccountName(accountNumber, data.bankCode), error: null }
}

/**
 * Connects the salon's own bank or MoMo account as a Paystack subaccount, so online booking
 * deposits are split at payment time and settle straight to the salon.
 */
export async function saveSettlementAccount(data: {
  bankCode: string; accountNumber: string
}): Promise<{ success: boolean; error?: string; accountName?: string }> {
  const tenantId = await requireOwnerTenant()
  const accountNumber = data.accountNumber.replace(/\s/g, '')
  if (!/^\d{6,20}$/.test(accountNumber)) return { success: false, error: 'Enter a valid account or MoMo number' }

  const { listGhanaSettlementBanks, upsertSubaccount, resolveAccountName } = await import('@/lib/services/paystack')
  const banks = await listGhanaSettlementBanks()
  const bank  = banks.find(b => b.code === data.bankCode)
  if (!bank) return { success: false, error: 'Choose your bank or mobile network' }

  const ref      = adminDb.collection('settings').doc(tenantId)
  const current  = (await ref.get()).data() ?? {}
  const tenant   = (await adminDb.collection('tenants').doc(tenantId).get()).data() ?? {}
  const { depositPlatformPercentServer } = await import('@/lib/deposit-config')
  const platformPercent = depositPlatformPercentServer()

  const result = await upsertSubaccount({
    existingCode:    current.paystackSubaccountCode ?? null,
    businessName:    current.salonName || tenant.name || 'GlowDesk salon',
    bankCode:        bank.code,
    accountNumber,
    platformPercent,
    contactEmail:    current.email,
    contactPhone:    current.phone,
  })
  if (!result.success || !result.subaccountCode) return { success: false, error: result.error }

  const accountName = result.accountName ?? await resolveAccountName(accountNumber, bank.code) ?? null
  await ref.set({
    paystackSubaccountCode:  result.subaccountCode,
    settlementType:          bank.type,
    settlementBankCode:      bank.code,
    settlementBankName:      bank.name,
    settlementAccountLast4:  accountNumber.slice(-4),
    settlementAccountName:   accountName,
    settlementUpdatedAt:     new Date().toISOString(),
  }, { merge: true })

  revalidatePath('/settings')
  return { success: true, accountName: accountName ?? undefined }
}

export async function savePayoutSettings(data: {
  momoNumber: string
  network: string
  ownerName: string
}): Promise<{ success: boolean; error?: string }> {
  const tenantId = await requireOwnerTenant().catch(() => null)
  if (!tenantId) return { success: false, error: 'Only the salon owner can change payouts' }

  const { createTransferRecipient } = await import('@/lib/services/paystack')
  const result = await createTransferRecipient({
    name:        data.ownerName,
    momoNumber:  data.momoNumber,
    network:     data.network,
  })

  if (!result.success) return { success: false, error: result.error }

  await adminDb.collection('settings').doc(tenantId).set({
    payoutMomoNumber:      data.momoNumber,
    payoutNetwork:         data.network,
    paystackRecipientCode: result.recipientCode,
  }, { merge: true })

  revalidatePath('/settings')
  return { success: true }
}

/** Whether the owner gets account texts from GlowDesk (renewals, trial ending, texts running low, news). */
export async function getGlowDeskTexts(): Promise<{ on: boolean }> {
  const user = await getSessionUser()
  if (!user?.tenantId || user.role !== 'owner') return { on: true }
  const t = (await adminDb.collection('tenants').doc(user.tenantId).get()).data() ?? {}
  return { on: t.platformTextsOptOut !== true }
}

export async function setGlowDeskTexts(on: boolean): Promise<void> {
  const user = await getSessionUser()
  if (!user?.tenantId || user.role !== 'owner') throw new Error('Only the salon owner can change this')
  await adminDb.collection('tenants').doc(user.tenantId).update({ platformTextsOptOut: !on, updatedAt: new Date().toISOString() })
}
