'use client'
import { useEffect, useState } from 'react'
import { MessageSquare, Loader2 } from 'lucide-react'

type Pack = { id: string; credits: number; priceGHS: number }
type Status = {
  month: string; bundle: number; used: number; left: number; topup: number
  sentThisMonth: number; packs: Pack[]; enabled: boolean
  tenantId: string; email: string | null; isOwner: boolean
}

const pop = () => (window as unknown as { PaystackPop?: any }).PaystackPop

/** Shows this month's text messages and lets the owner buy a top up pack. */
export function SmsCreditsCard() {
  const [s, setS]         = useState<Status | null>(null)
  const [buying, setBuy]  = useState<string | null>(null)
  const [msg, setMsg]     = useState<{ ok: boolean; text: string } | null>(null)

  const load = () => fetch('/api/billing/sms-status').then(r => r.ok ? r.json() : null).then(setS).catch(() => {})
  useEffect(() => { load() }, [])

  if (!s) return null

  const pct  = s.bundle > 0 ? Math.min(100, Math.round((s.used / s.bundle) * 100)) : 0
  const low  = pct >= 80
  const out  = s.left === 0 && s.topup === 0

  async function buy(pack: Pack) {
    if (!s) return
    setBuy(pack.id); setMsg(null)
    try {
      await new Promise<void>((resolve, reject) => {
        if (pop()?.setup) return resolve()
        const el = document.createElement('script')
        el.src = 'https://js.paystack.co/v1/inline.js'
        el.onload = () => resolve(); el.onerror = () => reject(new Error('Could not load Paystack'))
        document.head.appendChild(el)
      })
      const handler = pop().setup({
        key:      process.env.NEXT_PUBLIC_PAYSTACK_PLATFORM_KEY,
        email:    s.email ?? 'billing@glowdeskapp.online',
        amount:   pack.priceGHS * 100,
        currency: 'GHS',
        ref:      `GLOWDESK-SMS-${pack.credits}-${Date.now()}`,
        metadata: { type: 'sms_topup', pack: pack.id, tenantId: s.tenantId },
        channels: ['mobile_money', 'card'],
        onClose:  () => setBuy(null),
        callback: (tx: { reference: string }) => {
          fetch('/api/billing/sms-topup', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference: tx.reference }),
          }).then(async r => {
            const j = await r.json().catch(() => ({}))
            if (r.ok) { setMsg({ ok: true, text: `${pack.credits} texts added.` }); load() }
            else setMsg({ ok: false, text: `${j.error ?? 'We could not confirm the payment.'} Your reference is ${tx.reference}.` })
            setBuy(null)
          })
        },
      })
      handler.openIframe()
    } catch (e: any) {
      setMsg({ ok: false, text: e.message }); setBuy(null)
    }
  }

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-teal-600" />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Text messages this month</h3>
        </div>
        {!s.enabled && <span className="text-xs text-amber-600">Texting not switched on yet</span>}
      </div>

      <div>
        <div className="flex justify-between text-xs text-gray-600 dark:text-gray-400 mb-1.5">
          <span>{s.used} of {s.bundle} included texts used</span>
          <span>{s.topup > 0 ? `${s.topup} top up texts left` : `${s.left} left`}</span>
        </div>
        <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
          <div className={`h-full rounded-full ${low ? 'bg-amber-500' : 'bg-teal-500'}`} style={{ width: `${pct}%` }} />
        </div>
        {out ? (
          <p className="text-xs text-red-600 mt-2">You have used all your texts. Booking confirmations and reminders still go out; birthday, thank you and offer texts are paused until you top up or the month resets.</p>
        ) : low ? (
          <p className="text-xs text-amber-700 mt-2">You have used {pct}% of this month&apos;s texts. A top up keeps every message going.</p>
        ) : null}
      </div>

      {s.isOwner && (
        <div className="grid grid-cols-3 gap-2">
          {s.packs.map(p => (
            <button
              key={p.id} type="button" onClick={() => buy(p)} disabled={!!buying}
              className="rounded-xl border border-gray-200 dark:border-gray-700 px-2 py-2.5 text-center hover:border-teal-500 disabled:opacity-50"
            >
              <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{p.credits} texts</span>
              <span className="block text-xs text-gray-500">
                {buying === p.id ? <Loader2 className="h-3 w-3 animate-spin inline" /> : `GH₵${p.priceGHS}`}
              </span>
            </button>
          ))}
        </div>
      )}

      {msg && <p className={`text-xs ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
    </div>
  )
}
