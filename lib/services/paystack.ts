export type PaystackConfig = {
  enabled: boolean
  publicKey: string | null
}

export function getPaystackConfig(): PaystackConfig {
  const publicKey = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ?? null
  return { enabled: !!publicKey, publicKey }
}

export type InitializePaymentResult = {
  success: boolean
  authorizationUrl?: string
  reference?: string
  mock?: boolean
  error?: string
}

export async function initializePayment(data: {
  email: string
  amountGHS: number
  reference: string
  callbackUrl: string
  metadata?: Record<string, string>
}): Promise<InitializePaymentResult> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY
  if (!secretKey) {
    // Mock mode — log and return a fake reference
    console.log('[Paystack MOCK] Would initialize payment:', data)
    return {
      success: true,
      authorizationUrl: '#mock-paystack',
      reference: data.reference,
      mock: true,
    }
  }

  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email:        data.email,
      amount:       Math.round(data.amountGHS * 100), // Paystack uses kobo (pesewas for GHS)
      reference:    data.reference,
      callback_url: data.callbackUrl,
      currency:     'GHS',
      metadata:     data.metadata ?? {},
    }),
  })

  const json = await res.json()
  if (!res.ok || !json.status) {
    return { success: false, error: json.message ?? 'Payment initialization failed' }
  }

  return {
    success:          true,
    authorizationUrl: json.data.authorization_url,
    reference:        json.data.reference,
  }
}

export type VerifiedPayment = {
  success: boolean
  paid: boolean
  amount: number             // GHS
  currency?: string
  reference?: string
  metadata?: Record<string, unknown>
  customerCode?: string
  subaccountCode?: string    // set when the payment was split to a salon's subaccount
  error?: string
}

export function isMockAllowed() {
  return process.env.NODE_ENV !== 'production'
}

export async function verifyPayment(reference: string, secretKeyOverride?: string): Promise<VerifiedPayment> {
  const secretKey = secretKeyOverride ?? process.env.PAYSTACK_SECRET_KEY
  if (!secretKey) {
    // Never pretend a payment succeeded on the live site
    if (!isMockAllowed()) return { success: false, paid: false, amount: 0, error: 'Payments are not configured' }
    return { success: true, paid: true, amount: 0, error: 'Mock mode' }
  }

  const res  = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
    cache: 'no-store',
  })
  const json = await res.json()

  if (!res.ok || !json.status) {
    return { success: false, paid: false, amount: 0, error: json.message }
  }

  let metadata = json.data.metadata
  if (typeof metadata === 'string') { try { metadata = JSON.parse(metadata) } catch { metadata = {} } }

  return {
    success:      true,
    paid:         json.data.status === 'success',
    amount:       json.data.amount / 100,
    currency:     json.data.currency,
    reference:    json.data.reference,
    metadata:     (metadata && typeof metadata === 'object') ? metadata : {},
    customerCode: json.data.customer?.customer_code,
    subaccountCode: json.data.subaccount?.subaccount_code ?? undefined,
  }
}

// ── MoMo payout recipients ────────────────────────────────────────────────────

const NETWORK_CODES: Record<string, string> = {
  mtn: 'MTN', vodafone: 'VOD', airteltigo: 'ATL',
}

export async function createTransferRecipient(data: {
  name: string; momoNumber: string; network: string
}): Promise<{ success: boolean; recipientCode?: string; error?: string }> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY
  if (!secretKey) return { success: false, error: 'Payment not configured' }

  const res = await fetch('https://api.paystack.co/transferrecipient', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type:           'mobile_money',
      name:           data.name,
      account_number: data.momoNumber.replace(/\D/g, ''),
      bank_code:      NETWORK_CODES[data.network] ?? 'MTN',
      currency:       'GHS',
    }),
  })
  const json = await res.json()
  if (!res.ok || !json.status) return { success: false, error: json.message ?? 'Failed to create recipient' }
  return { success: true, recipientCode: json.data.recipient_code }
}

export async function initiateTransfer(data: {
  amountGHS: number; recipientCode: string; reason: string; reference?: string
}): Promise<{ success: boolean; transferCode?: string; error?: string }> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY
  if (!secretKey) return { success: false, error: 'Payment not configured' }

  const res = await fetch('https://api.paystack.co/transfer', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source:    'balance',
      amount:    Math.round(data.amountGHS * 100),
      recipient: data.recipientCode,
      reason:    data.reason,
      reference: data.reference,
      currency:  'GHS',
    }),
  })
  const json = await res.json()
  if (!res.ok || !json.status) return { success: false, error: json.message ?? 'Transfer failed' }
  return { success: true, transferCode: json.data.transfer_code }
}

// ── Subaccounts: each salon's deposits settle straight to its own bank or MoMo ──

export type SettlementBank = { code: string; name: string; type: 'mobile_money' | 'bank' }

function secret() {
  const k = process.env.PAYSTACK_SECRET_KEY
  if (!k) throw new Error('Payment not configured')
  return k
}

export async function listGhanaSettlementBanks(): Promise<SettlementBank[]> {
  const res  = await fetch('https://api.paystack.co/bank?currency=GHS&perPage=200', {
    headers: { Authorization: `Bearer ${secret()}` },
    next: { revalidate: 86400 },
  })
  const json = await res.json()
  if (!res.ok || !json.status) throw new Error(json.message ?? 'Could not load banks')
  return (json.data as any[])
    .filter(b => b.active !== false && b.code)
    .map(b => ({ code: String(b.code), name: String(b.name), type: b.type === 'mobile_money' ? 'mobile_money' as const : 'bank' as const }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Looks up the registered name on an account. Returns null when Paystack can't check it. */
export async function resolveAccountName(accountNumber: string, bankCode: string): Promise<string | null> {
  const res = await fetch(
    `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
    { headers: { Authorization: `Bearer ${secret()}` }, cache: 'no-store' },
  )
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.status) return null
  return json.data?.account_name ?? null
}

export async function upsertSubaccount(opts: {
  existingCode?: string | null
  businessName: string
  bankCode: string
  accountNumber: string
  platformPercent: number
  contactEmail?: string
  contactPhone?: string
}): Promise<{ success: boolean; subaccountCode?: string; accountName?: string; error?: string }> {
  const body = {
    business_name:         opts.businessName,
    settlement_bank:       opts.bankCode,
    account_number:        opts.accountNumber,
    percentage_charge:     opts.platformPercent,
    primary_contact_email: opts.contactEmail || undefined,
    primary_contact_phone: opts.contactPhone || undefined,
  }
  const url    = opts.existingCode ? `https://api.paystack.co/subaccount/${encodeURIComponent(opts.existingCode)}` : 'https://api.paystack.co/subaccount'
  const res    = await fetch(url, {
    method:  opts.existingCode ? 'PUT' : 'POST',
    headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.status) return { success: false, error: json?.message ?? 'Paystack could not save this account' }
  return {
    success:        true,
    subaccountCode: json.data.subaccount_code ?? opts.existingCode ?? undefined,
    accountName:    json.data.account_name ?? undefined,
  }
}
