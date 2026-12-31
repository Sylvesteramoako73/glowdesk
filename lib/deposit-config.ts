// GlowDesk's share of each online booking deposit (the salon gets the rest). Default 3%,
// override with DEPOSIT_PLATFORM_FEE_PCT in Vercel.
export function depositPlatformPercentServer() {
  const raw = process.env.DEPOSIT_PLATFORM_FEE_PCT
  const n   = raw === undefined || raw === '' ? 3 : Number(raw)
  return Number.isFinite(n) ? Math.max(0, Math.min(50, n)) : 3
}
export function paystackFeePercentServer() {
  const n = Number(process.env.PAYSTACK_FEE_PCT ?? 1.95)
  return Number.isFinite(n) && n > 0 && n < 10 ? n : 1.95
}
