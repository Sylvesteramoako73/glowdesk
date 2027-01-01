'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Script from 'next/script'
import {
  ArrowLeft, X, Search, Plus, Check, Loader2, Info, MapPin, Calendar, Clock, User, ShieldCheck, MessageCircle, CalendarDays,
} from 'lucide-react'
import type { Service, Staff, WorkingHours } from '@/lib/types'
import type { Location } from '@/lib/actions/locations'
import type { ServicePackage } from '@/lib/actions/packages'
import { quoteDeposit } from '@/lib/deposit-pricing'
import {
  accraNow, addDays, dateLabel, dayKeyOf, durationLabel, fmt12, hoursFor, money, slotsFor, toMin,
} from '@/lib/booking-page'
import { cn } from '@/lib/utils'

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

const PAYSTACK_KEY = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY ?? ''
const ACCENT = 'var(--bp-accent)'
const SOFT = 'var(--bp-soft)'
const DAYS_AHEAD = 60
const PACKAGES = 'Packages'

type Step = 'branch' | 'services' | 'time' | 'review'
type Busy = Record<string, [number, number][]>

type Props = {
  slug: string
  tenantId: string
  isDemo: boolean
  salonName: string
  logoUrl?: string
  phone?: string
  whatsapp?: string
  address?: string
  services: Service[]
  staff: Staff[]
  locations: Location[]
  packages: ServicePackage[]
  workingHours: WorkingHours
  depositPct: number
  feePct: number
  initialServices: string[]
}

export function BookingFlow(p: Props) {
  const multiLocation = p.locations.length > 1
  const steps: Step[] = multiLocation ? ['branch', 'services', 'time', 'review'] : ['services', 'time', 'review']
  const labels: Record<Step, string> = { branch: 'Branch', services: 'Services', time: 'Time', review: 'Review' }
  const salonHref = `/book/${p.slug}`

  const [step, setStep]         = useState<Step>(steps[0])
  const [locationId, setLocId]  = useState(multiLocation ? '' : (p.locations[0]?.id ?? ''))
  const [picked, setPicked]     = useState<string[]>(p.initialServices)
  const [staffId, setStaffId]   = useState('any')
  const [date, setDate]         = useState('')
  const [time, setTime]         = useState('')
  const [name, setName]         = useState('')
  const [phone, setPhone]       = useState('')
  const [email, setEmail]       = useState('')
  const [notes, setNotes]       = useState('')
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)
  const [paying, setPaying]     = useState(false)
  const [pendingRef, setPendingRef] = useState<string | null>(null)
  const [done, setDone]         = useState<null | { deposit: boolean }>(null)
  const topRef = useRef<HTMLDivElement>(null)

  const chosen   = p.services.filter(s => picked.includes(s.id))
  const total    = chosen.reduce((s, x) => s + x.price, 0)
  const duration = chosen.reduce((s, x) => s + x.duration, 0)
  const branch   = p.locations.find(l => l.id === locationId) ?? null
  const staffPool = locationId && p.staff.some(s => s.locationId)
    ? p.staff.filter(s => !s.locationId || s.locationId === locationId)
    : p.staff
  const stylist  = staffPool.find(s => s.id === staffId) ?? null

  const depositAmount = p.depositPct > 0 ? Math.round(total * p.depositPct / 100) : 0
  const quote = quoteDeposit(depositAmount, p.feePct)
  const canPayDeposit = depositAmount > 0 && !!PAYSTACK_KEY && !p.isDemo

  const idx = steps.indexOf(step)
  function go(s: Step) {
    setStep(s); setError('')
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  }
  function back() { idx > 0 ? go(steps[idx - 1]) : (window.location.href = salonHref) }

  const canContinue =
    step === 'branch'   ? !!locationId :
    step === 'services' ? picked.length > 0 :
    step === 'time'     ? !!date && !!time :
    !!name.trim() && phone.replace(/\D/g, '').length >= 9

  function next() {
    if (!canContinue) return
    if (step !== 'review') return go(steps[idx + 1])
    if (canPayDeposit) payDeposit()
    else book({ withDeposit: false })
  }

  // ── Saving the booking (same API as before) ───────────────────────────────
  async function book(opts: { withDeposit: boolean; ref?: string }) {
    if (!name.trim() || phone.replace(/\D/g, '').length < 9) { setError('Please add your name and phone number.'); return }
    setLoading(true); setError('')
    if (p.isDemo) {
      await new Promise(r => setTimeout(r, 600))
      setDone({ deposit: false }); setLoading(false); return
    }
    try {
      const res = await fetch('/api/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: p.tenantId,
          serviceIds: picked,
          staffId: staffId || 'any',
          locationId: locationId || null,
          date, startTime: time,
          name: name.trim(), phone: phone.trim(), email: email.trim(), notes: notes.trim(),
          depositPaid: opts.withDeposit,
          depositAmount: opts.withDeposit ? depositAmount : 0,
          ...(opts.ref ? { paystackRef: opts.ref } : {}),
          bookingRef: crypto.randomUUID(),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 409) { setTime(''); refreshBusy() }
        throw new Error(j.error ?? 'We could not save your booking. Please try again.')
      }
      setDone({ deposit: opts.withDeposit })
    } catch (err: any) {
      setError(err.message)
    }
    setLoading(false)
  }

  async function payDeposit() {
    if (paying) return
    if (!name.trim() || phone.replace(/\D/g, '').length < 9) { setError('Please add your name and phone number.'); return }
    setPaying(true); setError('')
    try {
      // The server sets the amount, fee and split, then the Paystack window opens
      const res = await fetch('/api/book/deposit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: p.tenantId, serviceIds: picked, name, phone, email }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Could not start the payment')
      if (!window.PaystackPop) throw new Error('The payment window is still loading. Please try again.')
      setPendingRef(j.reference)
      new window.PaystackPop().resumeTransaction(j.accessCode, {
        onSuccess: async (tx) => {
          setPendingRef(null)
          await book({ withDeposit: true, ref: tx?.reference ?? j.reference })
          setPaying(false)
        },
        onCancel: () => setPaying(false),
        onError:  (e) => { setError(e?.message ?? 'Payment failed'); setPaying(false) },
      })
    } catch (err: any) {
      setError(err.message); setPaying(false)
    }
  }

  // Safety net if the payment window closes without telling us: the server checks with Paystack
  async function confirmPaid() {
    if (!pendingRef) return
    setPaying(true)
    await book({ withDeposit: true, ref: pendingRef })
    setPaying(false)
  }

  // ── Free times ─────────────────────────────────────────────────────────────
  const [busy, setBusy] = useState<Busy>({})
  const [busyFor, setBusyFor] = useState('')
  const [busyLoading, setBusyLoading] = useState(false)

  function refreshBusy(d = date) {
    if (!d) return
    setBusyLoading(true)
    fetch(`/api/public/${encodeURIComponent(p.slug)}/availability?date=${d}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() : { busy: {} })
      .then(j => { setBusy(j.busy ?? {}); setBusyFor(d) })
      .catch(() => { setBusy({}); setBusyFor(d) })
      .finally(() => setBusyLoading(false))
  }
  useEffect(() => { if (date && busyFor !== date) refreshBusy(date) }, [date]) // eslint-disable-line react-hooks/exhaustive-deps

  const now = accraNow()
  const days = useMemo(() => Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(now.date, i)), [now.date])
  const openDays = days.filter(d => !hoursFor(p.workingHours, dayKeyOf(d)).closed)

  // Pick the first open day when the time step opens
  useEffect(() => {
    if (step === 'time' && !date && openDays[0]) setDate(openDays[0])
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  function isFree(slot: string) {
    const s = toMin(slot), e = s + Math.max(duration, 15)
    const clash = (id: string) => (busy[id] ?? []).some(([a, b]) => s < b && e > a)
    if (staffId && staffId !== 'any') return !clash(staffId)
    if (staffPool.length === 0) return true
    return staffPool.some(m => !clash(m.id))
  }

  const slots = date
    ? slotsFor(p.workingHours, date, duration)
        .filter(t => date !== now.date || toMin(t) >= now.minutes + 30)
        .filter(t => busyFor !== date || isFree(t))
    : []
  const groups = [
    { label: 'Morning',   items: slots.filter(t => toMin(t) < 720) },
    { label: 'Afternoon', items: slots.filter(t => toMin(t) >= 720 && toMin(t) < 1020) },
    { label: 'Evening',   items: slots.filter(t => toMin(t) >= 1020) },
  ].filter(g => g.items.length)

  // Drop a chosen time that is no longer offered
  useEffect(() => { if (time && busyFor === date && !slots.includes(time)) setTime('') }) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Services list ──────────────────────────────────────────────────────────
  const categories = useMemo(() => {
    const cats = [...new Set(p.services.map(s => s.category || 'Other'))]
    return p.packages.length ? [PACKAGES, ...cats] : cats
  }, [p.services, p.packages])
  const [cat, setCat] = useState(() => {
    const first = p.services.find(s => p.initialServices.includes(s.id))
    return first ? (first.category || 'Other') : (categories[0] ?? '')
  })
  const [query, setQuery] = useState('')

  function toggle(id: string) {
    setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= 10 ? prev : [...prev, id])
    setTime('')
  }
  function togglePackage(pkg: ServicePackage) {
    const ids = pkg.items.map(i => i.serviceId).filter(id => p.services.some(s => s.id === id))
    const all = ids.every(id => picked.includes(id))
    setPicked(prev => all ? prev.filter(id => !ids.includes(id)) : [...new Set([...prev, ...ids])].slice(0, 10))
    setTime('')
  }
  const countIn = (c: string) => c === PACKAGES ? 0 : chosen.filter(s => (s.category || 'Other') === c).length

  const q = query.trim().toLowerCase()
  const listed = q
    ? p.services.filter(s => s.name.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q))
    : p.services.filter(s => (s.category || 'Other') === cat)

  // ── Done ───────────────────────────────────────────────────────────────────
  if (done) {
    const start = `${date.replace(/-/g, '')}T${time.replace(':', '')}00`
    const endMin = toMin(time) + duration
    const end = `${date.replace(/-/g, '')}T${String(Math.floor(endMin / 60)).padStart(2, '0')}${String(endMin % 60).padStart(2, '0')}00`
    const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`${chosen.map(s => s.name).join(', ')} at ${p.salonName}`)}&dates=${start}/${end}&ctz=Africa/Accra${p.address ? `&location=${encodeURIComponent(p.address)}` : ''}`
    return (
      <>
        <FlowHeader {...p} salonHref={salonHref} steps={steps} labels={labels} idx={steps.length} onBack={() => (window.location.href = salonHref)} />
        <div className="mx-auto max-w-xl px-4 py-10 sm:py-16">
          <div className="rounded-3xl bg-white p-7 text-center sm:p-10">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full text-white" style={{ background: ACCENT }}>
              <Check className="h-8 w-8" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{done.deposit ? 'You are booked' : 'Booking request sent'}</h1>
            <p className="mt-2 text-[15px] text-[#6B6B6B]">
              {p.isDemo
                ? 'This is a sample page, so nothing was saved. On your own page this is where your client sees their booking.'
                : done.deposit
                  ? `Thanks, ${name.split(' ')[0]}. Your deposit is paid and ${p.salonName} has your booking.`
                  : `Thanks, ${name.split(' ')[0]}. ${p.salonName} will confirm your appointment shortly.`}
            </p>
            <ul className="mt-6 space-y-3 rounded-2xl bg-[#F7F7F8] p-5 text-left text-[15px]">
              <li className="flex gap-3"><Calendar className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />{dateLabel(date)}</li>
              <li className="flex gap-3"><Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />{fmt12(time)}, about {durationLabel(duration)}</li>
              <li className="flex gap-3"><Check className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />{chosen.map(s => s.name).join(', ')}</li>
              {branch && <li className="flex gap-3"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />{branch.name}</li>}
            </ul>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <a href={gcal} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#EFEFF0] text-[15px] font-semibold">
                <CalendarDays className="h-[18px] w-[18px]" /> Add to calendar
              </a>
              {p.whatsapp
                ? <a href={p.whatsapp} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#EFEFF0] text-[15px] font-semibold">
                    <MessageCircle className="h-[18px] w-[18px]" /> WhatsApp the salon
                  </a>
                : <a href={salonHref} className="flex h-12 items-center justify-center rounded-2xl bg-[#EFEFF0] text-[15px] font-semibold">Back to {p.salonName}</a>}
            </div>
            {p.whatsapp && <a href={salonHref} className="mt-4 inline-block text-sm font-semibold" style={{ color: ACCENT }}>Back to {p.salonName}</a>}
          </div>
        </div>
      </>
    )
  }

  // ── Summary shared by the side card and the phone bar ──────────────────────
  const primaryLabel =
    step !== 'review' ? 'Continue' :
    canPayDeposit ? `Pay deposit and book · ${money(quote.totalGHS)}` :
    'Confirm booking'
  const busyBtn = loading || paying

  const summary = (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Your booking</h2>
      {chosen.length === 0 ? (
        <p className="text-[15px] text-[#6B6B6B]">No services chosen yet.</p>
      ) : (
        <>
          {(branch || (date && time)) && (
            <div className="space-y-1.5 border-b border-[#EFEFF0] pb-4 text-sm text-[#3A3A3A]">
              {branch && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-[#8A8A8A]" />{branch.name}</p>}
              {date && time && <p className="flex items-center gap-2"><Calendar className="h-4 w-4 text-[#8A8A8A]" />{dateLabel(date)}, {fmt12(time)}</p>}
              {step === 'review' && <p className="flex items-center gap-2"><User className="h-4 w-4 text-[#8A8A8A]" />{stylist ? stylist.name : 'Any stylist'}</p>}
            </div>
          )}
          <ul className="space-y-3">
            {chosen.map(s => (
              <li key={s.id} className="flex justify-between gap-3 text-[15px]">
                <span><span className="block font-medium">{s.name}</span><span className="text-sm text-[#6B6B6B]">{durationLabel(s.duration)}</span></span>
                <span className="shrink-0 font-medium">{money(s.price)}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-[#EFEFF0] pt-4">
            <span className="font-semibold">Total</span>
            <span className="text-lg font-semibold">{money(total)}</span>
          </div>
        </>
      )}
    </div>
  )

  const primaryButton = (cls: string) => (
    <button onClick={next} disabled={!canContinue || busyBtn}
      className={cn('flex items-center justify-center gap-2 rounded-2xl font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40', cls)}
      style={{ background: ACCENT }}>
      {busyBtn ? <><Loader2 className="h-4 w-4 animate-spin" /> {paying ? 'Waiting for payment' : 'Booking'}</> : primaryLabel}
    </button>
  )

  return (
    <div ref={topRef}>
      {PAYSTACK_KEY && <Script src="https://js.paystack.co/v2/inline.js" strategy="lazyOnload" />}
      <FlowHeader {...p} salonHref={salonHref} steps={steps} labels={labels} idx={idx} onBack={back} />

      <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-36 pt-6 sm:px-6 sm:pt-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:pb-16">
        <main className="min-w-0">
          <p className="mb-1 font-mono text-xs uppercase tracking-[0.12em] text-[#6B6B6B] lg:hidden">Step {idx + 1} of {steps.length}</p>

          {/* Branch */}
          {step === 'branch' && (
            <>
              <h1 className="mb-6 text-3xl font-bold tracking-tight sm:text-4xl">Choose a branch</h1>
              <ul className="overflow-hidden rounded-3xl bg-white">
                {p.locations.map(l => (
                  <li key={l.id} className="border-b border-[#EFEFF0] last:border-0">
                    <button onClick={() => { setLocId(l.id); setStaffId('any'); setTime('') }}
                      className="flex w-full items-center gap-4 px-5 py-4 text-left transition sm:px-6"
                      style={locationId === l.id ? { background: SOFT } : undefined}>
                      <MapPin className="h-5 w-5 shrink-0 text-[#6B6B6B]" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-medium">{l.name}</span>
                        {l.address && <span className="block text-sm text-[#6B6B6B]">{l.address}</span>}
                      </span>
                      <Tick on={locationId === l.id} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* Services */}
          {step === 'services' && (
            <>
              <h1 className="mb-6 text-3xl font-bold tracking-tight sm:text-4xl">Choose services</h1>
              <div className="relative mb-4">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#8A8A8A]" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search services" aria-label="Search services"
                  className="h-12 w-full rounded-2xl border border-black/10 bg-white pl-11 pr-4 text-[15px] outline-none focus:border-black/30" />
              </div>
              {!q && (
                <div role="group" aria-label="Categories" className="mb-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible [&::-webkit-scrollbar]:hidden">
                  {categories.map(c => (
                    <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c}
                      className={cn('flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] transition',
                        cat === c ? 'bg-[#1A1A1A] font-medium text-white' : 'bg-white hover:bg-[#F7F7F8]')}>
                      {c}
                      {countIn(c) > 0 && (
                        <span className={cn('flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold',
                          cat === c ? 'bg-white text-[#1A1A1A]' : 'bg-[#1A1A1A] text-white')}>{countIn(c)}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              <ul className="overflow-hidden rounded-3xl bg-white">
                {!q && cat === PACKAGES && p.packages.map(pkg => {
                  const ids = pkg.items.map(i => i.serviceId)
                  const on = ids.length > 0 && ids.every(id => picked.includes(id))
                  const save = pkg.originalTotal - pkg.price
                  return (
                    <li key={pkg.id} className="border-b border-[#EFEFF0] last:border-0">
                      <button onClick={() => togglePackage(pkg)} className="flex w-full items-center gap-4 px-5 py-4 text-left transition sm:px-6" style={on ? { background: SOFT } : undefined}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-medium">{pkg.name}</span>
                          <span className="block text-sm text-[#6B6B6B]">{pkg.items.map(i => i.serviceName).join(', ')}</span>
                          <span className="mt-1 block text-sm text-[#6B6B6B]">Package price {money(pkg.price)}{save > 0 ? `, saves ${money(save)}` : ''}</span>
                        </span>
                        <Tick on={on} />
                      </button>
                    </li>
                  )
                })}
                {(q || cat !== PACKAGES) && listed.map(s => {
                  const on = picked.includes(s.id)
                  return (
                    <li key={s.id} className="border-b border-[#EFEFF0] last:border-0">
                      <button onClick={() => toggle(s.id)} aria-pressed={on}
                        className="flex w-full items-center gap-4 px-5 py-4 text-left transition hover:bg-[#FAFAFA] sm:px-6"
                        style={on ? { background: SOFT } : undefined}>
                        <span className="min-w-0 flex-1">
                          <span className="block text-base font-medium">{s.name}</span>
                          <span className="block text-sm text-[#6B6B6B]">{money(s.price)} · {durationLabel(s.duration)}</span>
                          {s.description && <span className="mt-1 block text-[13px] text-[#8A8A8A]">{s.description}</span>}
                        </span>
                        <Tick on={on} />
                      </button>
                    </li>
                  )
                })}
                {q && listed.length === 0 && <li className="p-8 text-center text-[15px] text-[#6B6B6B]">No services match that search.</li>}
              </ul>
            </>
          )}

          {/* Time */}
          {step === 'time' && (
            <>
              <h1 className="mb-6 text-3xl font-bold tracking-tight sm:text-4xl">Choose a time</h1>

              {staffPool.length > 1 && (
                <div className="mb-6">
                  <p className="mb-2 text-sm font-semibold">Stylist</p>
                  <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {[{ id: 'any', name: 'Any stylist' }, ...staffPool].map(m => (
                      <button key={m.id} onClick={() => { setStaffId(m.id); setTime('') }} aria-pressed={staffId === m.id}
                        className={cn('flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] transition',
                          staffId === m.id ? 'bg-[#1A1A1A] font-medium text-white' : 'bg-white hover:bg-[#F7F7F8]')}>
                        {m.id !== 'any' && (
                          <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                            staffId === m.id ? 'bg-white/20' : 'bg-[#EFEFF0]')}>{m.name[0]}</span>
                        )}
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''}
                </h2>
                <label className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-white" aria-label="Pick another date">
                  <CalendarDays className="h-[18px] w-[18px]" />
                  <input type="date" min={days[0]} max={days[days.length - 1]} value={date}
                    onChange={e => { if (e.target.value) { setDate(e.target.value); setTime('') } }}
                    className="absolute inset-0 cursor-pointer opacity-0" />
                </label>
              </div>

              <DateStrip days={days} date={date} hours={p.workingHours} onPick={d => { setDate(d); setTime('') }} />

              <div className="mt-6">
                {!date ? null : hoursFor(p.workingHours, dayKeyOf(date)).closed ? (
                  <Notice>The salon is closed on {dateLabel(date)}. Please pick another day.</Notice>
                ) : busyLoading && busyFor !== date ? (
                  <div className="flex items-center gap-2 py-6 text-[15px] text-[#6B6B6B]"><Loader2 className="h-4 w-4 animate-spin" /> Checking free times</div>
                ) : groups.length === 0 ? (
                  <Notice>There are no free times left on {dateLabel(date)}. Please pick another day.</Notice>
                ) : (
                  <div className="space-y-6">
                    {groups.map(g => (
                      <section key={g.label} aria-label={g.label}>
                        <h3 className="mb-2.5 font-mono text-xs uppercase tracking-[0.12em] text-[#6B6B6B]">{g.label}</h3>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">
                          {g.items.map(t => (
                            <button key={t} onClick={() => setTime(t)} aria-pressed={time === t}
                              className={cn('h-12 rounded-2xl text-[15px] transition', time === t ? 'font-semibold text-white' : 'bg-white hover:bg-[#F7F7F8]')}
                              style={time === t ? { background: ACCENT } : undefined}>
                              {fmt12(t)}
                            </button>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>

              {duration > 0 && (
                <p className="mt-6 flex items-start gap-2 text-sm text-[#6B6B6B]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  Your visit takes about {durationLabel(duration)}. {stylist ? `${stylist.name} will look after you.` : 'The salon will assign your stylist.'}
                </p>
              )}
            </>
          )}

          {/* Review */}
          {step === 'review' && (
            <>
              <h1 className="mb-6 text-3xl font-bold tracking-tight sm:text-4xl">Review and confirm</h1>
              <div className="space-y-4">
                <div className="rounded-3xl bg-white p-5 sm:p-6 lg:hidden">{summary}</div>

                <div className="space-y-4 rounded-3xl bg-white p-5 sm:p-6">
                  <h2 className="text-lg font-semibold">Your details</h2>
                  <Field label="Full name">
                    <input value={name} onChange={e => setName(e.target.value)} autoComplete="name" placeholder="Your full name" className={inputCls} />
                  </Field>
                  <Field label="Phone number" hint="We send your booking and reminder by text">
                    <input value={phone} onChange={e => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="024 000 0000" className={inputCls} />
                  </Field>
                  <Field label="Email" optional>
                    <input value={email} onChange={e => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="you@email.com" className={inputCls} />
                  </Field>
                  <Field label="Notes for the salon" optional>
                    <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} maxLength={500}
                      placeholder="Preferences, allergies or anything the salon should know" className={cn(inputCls, 'h-auto py-3')} />
                  </Field>
                </div>

                {canPayDeposit && (
                  <div className="space-y-3 rounded-3xl bg-white p-5 sm:p-6">
                    <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-5 w-5" style={{ color: ACCENT }} /> Secure your booking</h2>
                    <p className="text-[15px] text-[#3A3A3A]">
                      A {p.depositPct}% deposit confirms your booking straight away and comes off your bill at the salon. You can pay with mobile money or card.
                    </p>
                    <div className="space-y-1.5 rounded-2xl bg-[#F7F7F8] p-4 text-[15px]">
                      <div className="flex justify-between"><span>Deposit</span><span>{money(quote.depositGHS)}</span></div>
                      <div className="flex justify-between text-[#6B6B6B]"><span>Processing fee</span><span>{money(quote.feeGHS)}</span></div>
                      <div className="flex justify-between border-t border-black/5 pt-1.5 font-semibold"><span>Total today</span><span>{money(quote.totalGHS)}</span></div>
                    </div>
                    {pendingRef && !loading && (
                      <button onClick={confirmPaid} className="text-sm font-semibold underline" style={{ color: ACCENT }}>I have paid, finish my booking</button>
                    )}
                    <button onClick={() => book({ withDeposit: false })} disabled={busyBtn || !canContinue}
                      className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#EFEFF0] text-[15px] font-semibold transition hover:bg-[#E4E4E6] disabled:opacity-40">
                      Book without paying now
                    </button>
                  </div>
                )}

                {error && <div className="rounded-2xl bg-red-50 px-4 py-3 text-[15px] text-red-700">{error}</div>}
                <p className="text-center text-xs text-[#8A8A8A]">No account needed. Your details go only to {p.salonName}.</p>
              </div>
            </>
          )}

          {step !== 'review' && error && <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-[15px] text-red-700">{error}</div>}
        </main>

        {/* Side card on larger screens */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-5 rounded-3xl bg-white p-6">
            {summary}
            {primaryButton('h-12 w-full text-[15px]')}
          </div>
        </aside>
      </div>

      {/* Bar on phones */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-white px-4 py-3 lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {step === 'time' && !time ? 'Choose a time' : chosen.length ? `${chosen.length} service${chosen.length === 1 ? '' : 's'} · ${durationLabel(duration)}` : 'No services chosen'}
            </p>
            <p className="truncate text-sm text-[#6B6B6B]">{money(total)}</p>
          </div>
          {primaryButton(step === 'review' && canPayDeposit ? 'h-12 shrink-0 px-4 text-sm' : 'h-12 shrink-0 px-7 text-[15px]')}
        </div>
      </div>
    </div>
  )
}

// ── Small parts ──────────────────────────────────────────────────────────────

const inputCls = 'h-12 w-full rounded-2xl border border-black/10 bg-white px-4 text-[15px] outline-none transition focus:border-black/30'

function Field({ label, hint, optional, children }: { label: string; hint?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}{optional && <span className="font-normal text-[#8A8A8A]"> (optional)</span>}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#8A8A8A]">{hint}</span>}
    </label>
  )
}

function Tick({ on }: { on: boolean }) {
  return (
    <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition', on ? 'text-white' : 'bg-[#EFEFF0]')}
      style={on ? { background: ACCENT } : undefined} aria-hidden>
      {on ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
    </span>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-2xl bg-[#E4E4E6] px-4 py-3.5 text-[15px] text-[#3A3A3A]">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />{children}
    </div>
  )
}

function DateStrip({ days, date, hours, onPick }: { days: string[]; date: string; hours: WorkingHours; onPick: (d: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-on="true"]')
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [date])
  return (
    <div ref={ref} role="group" aria-label="Days" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      {days.map(d => {
        const closed = hoursFor(hours, dayKeyOf(d)).closed
        const on = d === date
        const dt = new Date(`${d}T12:00:00Z`)
        const wd = dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
        const num = dt.getUTCDate()
        return closed ? (
          <div key={d} aria-label={`${dateLabel(d)}, closed`}
            className="flex h-[68px] w-[54px] shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-black/15 bg-[#E8E8EA] text-[#9A9A9A]">
            <span className="text-xs">Closed</span>
            <span className="text-lg font-medium line-through">{num}</span>
          </div>
        ) : (
          <button key={d} data-on={on} onClick={() => onPick(d)} aria-pressed={on} aria-label={dateLabel(d)}
            className={cn('flex h-[68px] w-[54px] shrink-0 flex-col items-center justify-center rounded-2xl transition',
              on ? 'bg-[#1A1A1A] text-white' : 'bg-white hover:bg-[#F7F7F8]')}>
            <span className={cn('text-xs', on ? 'text-white/80' : 'text-[#6B6B6B]')}>{wd}</span>
            <span className="text-lg font-semibold">{num}</span>
          </button>
        )
      })}
    </div>
  )
}

function FlowHeader({ salonName, logoUrl, salonHref, steps, labels, idx, onBack }: {
  salonName: string; logoUrl?: string; salonHref: string; steps: Step[]; labels: Record<Step, string>; idx: number; onBack: () => void
}) {
  const pct = Math.min(100, ((idx + 1) / steps.length) * 100)
  return (
    <header className="sticky top-0 z-40 border-b border-black/5 bg-white">
      <div className="mx-auto grid h-16 max-w-6xl grid-cols-[auto_1fr_auto] items-center gap-3 px-4 sm:h-[72px] sm:px-6">
        <div className="flex items-center gap-3">
          <button onClick={onBack} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#EFEFF0]">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <a href={salonHref} className="hidden max-w-[200px] truncate text-lg font-bold tracking-tight lg:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logoUrl ? <img src={logoUrl} alt={salonName} className="h-9 w-auto max-w-[160px] object-contain" /> : salonName}
          </a>
        </div>
        <div className="flex justify-center">
          <a href={salonHref} className="truncate text-base font-bold tracking-tight lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logoUrl ? <img src={logoUrl} alt={salonName} className="h-8 w-auto max-w-[150px] object-contain" /> : salonName}
          </a>
          <ol aria-label={`Step ${Math.min(idx + 1, steps.length)} of ${steps.length}`} className="hidden items-center gap-5 lg:flex">
            {steps.map((s, i) => (
              <li key={s} className={cn('flex items-center gap-2 text-[15px]', i === idx ? 'font-semibold text-[#1A1A1A]' : 'text-[#8A8A8A]')}>
                <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                  i === idx ? 'text-white' : i < idx ? 'text-[#1A1A1A]' : 'bg-[#EFEFF0]')}
                  style={i === idx ? { background: ACCENT } : i < idx ? { background: SOFT } : undefined}>
                  {i < idx ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                {labels[s]}
              </li>
            ))}
          </ol>
        </div>
        <a href={salonHref} aria-label="Close booking" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#EFEFF0]">
          <X className="h-5 w-5" />
        </a>
      </div>
      <div className="h-[3px] bg-transparent lg:hidden">
        <div className="h-full transition-all" style={{ width: `${pct}%`, background: ACCENT }} />
      </div>
    </header>
  )
}
