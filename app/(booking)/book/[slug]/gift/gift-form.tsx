'use client'
import { useState } from 'react'
import Script from 'next/script'
import { Gift, Check, Loader2, MessageCircle, Phone, ShieldCheck, Copy } from 'lucide-react'
import { quoteDeposit } from '@/lib/deposit-pricing'
import { money } from '@/lib/booking-page'
import { cn } from '@/lib/utils'

const PAYSTACK_KEY = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ?? ''
const ACCENT = 'var(--bp-accent)'
const SOFT = 'var(--bp-soft)'
const PRESETS = [100, 200, 300, 500]
const MIN = 50
const MAX = 5000

declare global {
  interface Window {
    PaystackPop: new () => {
      resumeTransaction(accessCode: string, callbacks?: {
        onSuccess?: (tx: { reference: string }) => void
        onCancel?: () => void
        onError?: (err: { message?: string }) => void
      }): void
    }
  }
}

const inputCls = 'h-12 w-full rounded-2xl border border-black/10 bg-white px-4 text-[15px] outline-none transition focus:border-black/30'

export function GiftForm(p: {
  tenantId: string; slug: string; salonName: string; canPayOnline: boolean; isDemo: boolean
  whatsapp?: string; phone?: string; feePct: number
}) {
  const [amount, setAmount] = useState(200)
  const [custom, setCustom] = useState('')
  const [forSelf, setForSelf] = useState(false)
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [message, setMessage] = useState('')
  const [buyerName, setBuyerName] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('')
  const [buyerEmail, setBuyerEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pendingRef, setPendingRef] = useState<string | null>(null)
  const [done, setDone] = useState<null | { code: string; valueGHS: number; recipientName: string }>(null)
  const [copied, setCopied] = useState(false)

  const value = custom ? Math.round(Number(custom)) : amount
  const valid = value >= MIN && value <= MAX
  const quote = quoteDeposit(valid ? value : 0, p.feePct)
  const toName = forSelf ? buyerName : recipientName
  const ready = valid && buyerName.trim() && buyerPhone.replace(/\D/g, '').length >= 9 && toName.trim()

  async function finish(reference: string) {
    const res = await fetch('/api/gift/complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: p.tenantId, reference }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error ?? 'We could not confirm the payment yet. Please try again.')
    setDone(j); setPendingRef(null)
  }

  async function pay() {
    if (!ready || busy) return
    setBusy(true); setError('')
    if (p.isDemo) {
      await new Promise(r => setTimeout(r, 600))
      setDone({ code: 'GIFT-SAMP-LE00', valueGHS: value, recipientName: toName.trim() })
      setBusy(false); return
    }
    try {
      const res = await fetch('/api/gift/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: p.tenantId, valueGHS: value,
          buyerName: buyerName.trim(), buyerPhone: buyerPhone.trim(), buyerEmail: buyerEmail.trim(),
          recipientName: toName.trim(), recipientPhone: forSelf ? '' : recipientPhone.trim(), message: message.trim(),
        }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Could not start the payment')
      if (!window.PaystackPop) throw new Error('The payment window is still loading. Please try again.')
      setPendingRef(j.reference)
      new window.PaystackPop().resumeTransaction(j.accessCode, {
        onSuccess: async (tx) => {
          try { await finish(tx?.reference ?? j.reference) } catch (e: any) { setError(e.message) }
          setBusy(false)
        },
        onCancel: () => setBusy(false),
        onError: (e) => { setError(e?.message ?? 'Payment failed'); setBusy(false) },
      })
    } catch (e: any) {
      setError(e.message); setBusy(false)
    }
  }

  async function confirmPaid() {
    if (!pendingRef) return
    setBusy(true); setError('')
    try { await finish(pendingRef) } catch (e: any) { setError(e.message) }
    setBusy(false)
  }

  if (done) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl bg-white p-7 text-center sm:p-10">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full text-white" style={{ background: ACCENT }}><Check className="h-8 w-8" /></div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your gift card is ready</h1>
        <p className="mt-2 text-[15px] text-[#6B6B6B]">
          {p.isDemo
            ? 'This is a sample page, so nothing was paid or saved.'
            : `A ${money(done.valueGHS)} gift card for ${done.recipientName} at ${p.salonName}. We have sent the code by text.`}
        </p>
        <div className="mt-6 rounded-2xl p-5" style={{ background: SOFT }}>
          <p className="text-xs font-medium uppercase tracking-wider text-[#6B6B6B]">Gift card code</p>
          <p className="mt-1 font-mono text-2xl font-semibold tracking-wider">{done.code}</p>
          <button onClick={() => { navigator.clipboard?.writeText(done.code); setCopied(true) }}
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: ACCENT }}>
            <Copy className="h-4 w-4" /> {copied ? 'Copied' : 'Copy code'}
          </button>
        </div>
        <p className="mt-5 text-sm text-[#6B6B6B]">Show this code at the salon to pay with the gift card.</p>
        <a href={`/book/${p.slug}`} className="mt-5 inline-block text-sm font-semibold" style={{ color: ACCENT }}>Back to {p.salonName}</a>
      </div>
    )
  }

  const waText = `Hello ${p.salonName}, I would like to buy a ${money(value)} gift card.`
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14">
      {PAYSTACK_KEY && p.canPayOnline && <Script src="https://js.paystack.co/v2/inline.js" strategy="lazyOnload" />}
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Gift cards</h1>
        <p className="mt-3 max-w-2xl text-[15px] text-[#3A3A3A] sm:text-base">
          Send someone a visit to {p.salonName}. They can use it on any service, and the gift card code arrives by text.
        </p>

        <section className="mt-8 rounded-3xl bg-white p-5 sm:p-6">
          <h2 className="mb-4 text-lg font-semibold">Choose an amount</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PRESETS.map(a => (
              <button key={a} onClick={() => { setAmount(a); setCustom('') }} aria-pressed={!custom && amount === a}
                className={cn('h-14 rounded-2xl text-base font-semibold transition', !custom && amount === a ? 'text-white' : 'bg-[#EFEFF0] hover:bg-[#E4E4E6]')}
                style={!custom && amount === a ? { background: ACCENT } : undefined}>
                GHS {a}
              </button>
            ))}
          </div>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-medium">Or enter an amount</span>
            <input value={custom} onChange={e => setCustom(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric"
              placeholder={`GHS ${MIN} to ${MAX}`} className={inputCls} />
            {custom && !valid && <span className="mt-1 block text-xs text-red-600">Please choose between GHS {MIN} and GHS {MAX}.</span>}
          </label>
        </section>

        {p.canPayOnline || p.isDemo ? (
          <>
            <section className="mt-4 space-y-4 rounded-3xl bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Who is it for</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={forSelf} onChange={e => setForSelf(e.target.checked)} className="h-4 w-4 accent-[var(--bp-accent)]" />
                  It is for me
                </label>
              </div>
              {!forSelf && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block"><span className="mb-1.5 block text-sm font-medium">Their name</span>
                    <input value={recipientName} onChange={e => setRecipientName(e.target.value)} placeholder="Who gets the gift" className={inputCls} /></label>
                  <label className="block"><span className="mb-1.5 block text-sm font-medium">Their phone <span className="font-normal text-[#8A8A8A]">(optional)</span></span>
                    <input value={recipientPhone} onChange={e => setRecipientPhone(e.target.value)} type="tel" inputMode="tel" placeholder="We text them the code" className={inputCls} /></label>
                </div>
              )}
              <label className="block"><span className="mb-1.5 block text-sm font-medium">Message <span className="font-normal text-[#8A8A8A]">(optional)</span></span>
                <textarea value={message} onChange={e => setMessage(e.target.value)} rows={2} maxLength={200}
                  placeholder="Happy birthday, enjoy your pamper day" className={cn(inputCls, 'h-auto py-3')} /></label>
            </section>

            <section className="mt-4 space-y-4 rounded-3xl bg-white p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Your details</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className="mb-1.5 block text-sm font-medium">Your name</span>
                  <input value={buyerName} onChange={e => setBuyerName(e.target.value)} autoComplete="name" placeholder="Your full name" className={inputCls} /></label>
                <label className="block"><span className="mb-1.5 block text-sm font-medium">Your phone</span>
                  <input value={buyerPhone} onChange={e => setBuyerPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="024 000 0000" className={inputCls} /></label>
              </div>
              <label className="block"><span className="mb-1.5 block text-sm font-medium">Email <span className="font-normal text-[#8A8A8A]">(optional)</span></span>
                <input value={buyerEmail} onChange={e => setBuyerEmail(e.target.value)} type="email" autoComplete="email" placeholder="you@email.com" className={inputCls} /></label>
            </section>
          </>
        ) : (
          <section className="mt-4 rounded-3xl bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Get your gift card from the salon</h2>
            <p className="mt-1 text-[15px] text-[#3A3A3A]">{p.salonName} sells gift cards at the salon. Send them a message and they will set one up for you.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {p.whatsapp && (
                <a href={`${p.whatsapp}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-12 items-center gap-2 rounded-2xl px-5 text-[15px] font-semibold text-white" style={{ background: ACCENT }}>
                  <MessageCircle className="h-[18px] w-[18px]" /> Ask on WhatsApp
                </a>
              )}
              {p.phone && (
                <a href={`tel:${p.phone}`} className="inline-flex h-12 items-center gap-2 rounded-2xl bg-[#EFEFF0] px-5 text-[15px] font-semibold">
                  <Phone className="h-[18px] w-[18px]" /> Call the salon
                </a>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Card preview and pay */}
      <aside>
        <div className="space-y-5 rounded-3xl bg-white p-6 lg:sticky lg:top-24">
          <div className="relative aspect-[1.6] overflow-hidden rounded-2xl p-5 text-white" style={{ background: `linear-gradient(145deg, ${'var(--bp-accent)'}, #1A1A1A)` }}>
            <Gift className="h-7 w-7 opacity-90" />
            <p className="absolute bottom-5 left-5 right-5">
              <span className="block text-sm opacity-80">{p.salonName}</span>
              <span className="block text-3xl font-bold">{valid ? money(value) : 'GHS'}</span>
              {toName.trim() && <span className="block text-sm opacity-80">For {toName.trim()}</span>}
            </p>
          </div>
          {(p.canPayOnline || p.isDemo) && (
            <>
              <div className="space-y-1.5 text-[15px]">
                <div className="flex justify-between"><span>Gift card</span><span>{money(quote.depositGHS)}</span></div>
                <div className="flex justify-between text-[#6B6B6B]"><span>Processing fee</span><span>{money(quote.feeGHS)}</span></div>
                <div className="flex justify-between border-t border-[#EFEFF0] pt-2 font-semibold"><span>Total today</span><span>{money(quote.totalGHS)}</span></div>
              </div>
              {error && <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
              <button onClick={pay} disabled={!ready || busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40"
                style={{ background: ACCENT }}>
                {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Waiting for payment</> : <><ShieldCheck className="h-4 w-4" /> Pay {valid ? money(quote.totalGHS) : ''}</>}
              </button>
              {pendingRef && (
                <button onClick={confirmPaid} className="w-full text-sm font-semibold underline" style={{ color: ACCENT }}>I have paid, show my gift card</button>
              )}
              <p className="text-center text-xs text-[#8A8A8A]">Pay with mobile money or card. The money goes to {p.salonName}.</p>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
