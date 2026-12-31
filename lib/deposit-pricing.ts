// Pure deposit maths, shared by the booking page (to show the price) and the server (to charge it).
// The client pays Paystack's fee on top of the deposit, so the salon gets its full 97% share.

export const DEFAULT_PAYSTACK_FEE_PCT   = 1.95   // Paystack Ghana local fee
export const DEFAULT_PLATFORM_SHARE_PCT = 3      // GlowDesk's share of the deposit

export type DepositQuote = {
  depositGHS:   number   // what counts against the client's bill
  feeGHS:       number   // Paystack fee, paid by the client
  totalGHS:     number   // what the client pays
  salonGHS:     number   // what settles to the salon
  platformGHS:  number   // GlowDesk's share
  totalPesewas: number
  /** Pesewas kept by GlowDesk's main account: its share plus the fee, which Paystack then takes. */
  mainChargePesewas: number
}

export function quoteDeposit(depositGHS: number, feePct = DEFAULT_PAYSTACK_FEE_PCT, platformPct = DEFAULT_PLATFORM_SHARE_PCT): DepositQuote {
  const deposit = Math.round(depositGHS * 100)                        // pesewas
  const total   = Math.ceil(deposit / (1 - feePct / 100))             // gross up so the fee is covered
  const fee     = total - deposit
  const platform = Math.round(deposit * platformPct / 100)
  return {
    depositGHS:   deposit / 100,
    feeGHS:       fee / 100,
    totalGHS:     total / 100,
    salonGHS:     (deposit - platform) / 100,
    platformGHS:  platform / 100,
    totalPesewas: total,
    mainChargePesewas: platform + fee,
  }
}
