'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Send, FlaskConical, RefreshCw } from 'lucide-react'
import { AutomaticTexts } from '@/components/admin/automatic-texts'

type Salon = { id: string; salon: string; plan: string; status: string; phone: string | null; optedOut: boolean }
type Log   = { id: string; to: string; message: string; status: string; kind: string; createdAt: string; error?: string | null }

import { NOTICE_DEFS } from '@/lib/platform-notice-defaults'
const KIND_LABEL: Record<string, string> = {
  admin_message: 'Your message', admin_test: 'Test',
  ...Object.fromEntries(NOTICE_DEFS.map(d => [d.kind, d.label])),
}

const TEMPLATES = [
  { label: 'Renewal reminder', text: 'Hi {{name}}, your GlowDesk plan for {{salon}} is due for renewal soon. Renew at app.glowdeskapp.online/pricing to keep things running.' },
  { label: 'New feature',      text: 'Hi {{name}}, GlowDesk can now text your clients booking confirmations and reminders. You can see your text balance on your dashboard.' },
  { label: 'Check in',         text: 'Hi {{name}}, this is GlowDesk. How is {{salon}} finding the app? Reply or call us on 0557001326 if you need any help.' },
]

export default function AdminMessagesPage() {
  const [salons, setSalons]   = useState<Salon[]>([])
  const [logs, setLogs]       = useState<Log[]>([])
  const [meta, setMeta]       = useState({ texting: false, quietHours: false, testNumber: '', keyInfo: null as null | { set: boolean; length: number; hadExtraCharacters: boolean } })
  const [picked, setPicked]   = useState<Set<string>>(new Set())
  const [filter, setFilter]   = useState<'all' | 'active' | 'trialing'>('all')
  const [message, setMessage] = useState('')
  const [busy, setBusy]       = useState<'send' | 'test' | null>(null)
  const [note, setNote]       = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const r = await fetch('/api/admin/messages'); if (!r.ok) return
    const j = await r.json()
    setSalons(j.salons ?? []); setLogs(j.logs ?? [])
    setMeta({ texting: j.texting, quietHours: j.quietHours, testNumber: j.testNumber, keyInfo: j.keyInfo ?? null })
  }, [])
  useEffect(() => { load() }, [load])

  const shown     = useMemo(() => salons.filter(s => filter === 'all' || s.status === filter), [salons, filter])
  const reachable = shown.filter(s => s.phone && !s.optedOut)
  const credits   = Math.max(1, Math.ceil(message.length / 153))

  function toggle(id: string) {
    setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function send(mode: 'send' | 'test') {
    if (mode === 'send' && !confirm(`Send this text to ${picked.size} salon owner${picked.size === 1 ? '' : 's'}?`)) return
    setBusy(mode); setNote(null)
    const r = await fetch('/api/admin/messages', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mode === 'test' ? { mode, message } : { mode, message, tenantIds: Array.from(picked) }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) setNote({ ok: false, text: j.error ?? 'Something went wrong' })
    else if (mode === 'test') setNote({ ok: true, text: `Test sent to ${meta.testNumber}.` })
    else setNote({ ok: true, text: `Sent ${j.sent}, failed ${j.failed}${j.skipped?.length ? `, skipped ${j.skipped.length} (${j.skipped.map((s: any) => `${s.salon}: ${s.reason}`).join('; ')})` : ''}.` })
    setBusy(null); load()
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Messages</h1>
          <p className="text-sm text-gray-400 mt-1">Text salon owners from GlowDesk. Uses GlowDesk&apos;s own mNotify credit, never a salon&apos;s bundle.</p>
        </div>
        <button onClick={load} className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/5"><RefreshCw className="h-4 w-4" /></button>
      </div>

      {!meta.texting && <p className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-sm text-amber-300">Texting is not switched on. Add MNOTIFY_API_KEY in Vercel.</p>}
      {meta.keyInfo?.set && (
        <p className="text-xs text-gray-500">mNotify key in Vercel: {meta.keyInfo.length} characters{meta.keyInfo.hadExtraCharacters ? ', extra spaces removed' : ''}. Check it matches the length of the key in mNotify.</p>
      )}
      {meta.quietHours && <p className="rounded-lg bg-gray-800 px-4 py-3 text-sm text-gray-300">It is quiet hours in Ghana (9 PM to 8 AM). Messages to salons wait until 8 AM, but you can still send a test to {meta.testNumber}.</p>}

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 rounded-xl bg-gray-900 border border-gray-800 p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {TEMPLATES.map(t => (
              <button key={t.label} onClick={() => setMessage(t.text)} className="text-xs px-3 py-1.5 rounded-full border border-gray-700 text-gray-300 hover:border-gray-500">{t.label}</button>
            ))}
          </div>
          <textarea
            value={message} onChange={e => setMessage(e.target.value)} rows={5} maxLength={480}
            placeholder="Write your message. {{name}} becomes the owner's first name and {{salon}} the salon name."
            className="w-full rounded-lg bg-gray-950 border border-gray-700 px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 focus:outline-none focus:border-teal-500"
          />
          <p className="text-xs text-gray-500">{message.length} characters, {credits} text{credits === 1 ? '' : 's'} per owner. Sent as GlowDesk.</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => send('test')} disabled={!!busy || !meta.texting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-200 hover:bg-white/5 disabled:opacity-50">
              {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />} Send test to {meta.testNumber || 'my number'}
            </button>
            <button onClick={() => send('send')} disabled={!!busy || !meta.texting || meta.quietHours || picked.size === 0 || message.trim().length < 5}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-gray-900 text-sm font-semibold hover:bg-gray-100 disabled:opacity-50">
              {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send to {picked.size} owner{picked.size === 1 ? '' : 's'}
            </button>
          </div>
          {note && <p className={`text-sm ${note.ok ? 'text-green-400' : 'text-red-400'}`}>{note.text}</p>}
        </div>

        <div className="lg:col-span-2 rounded-xl bg-gray-900 border border-gray-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Salon owners</p>
            <select value={filter} onChange={e => setFilter(e.target.value as any)} className="bg-gray-950 border border-gray-700 rounded-md text-xs text-gray-300 px-2 py-1">
              <option value="all">All</option><option value="active">Paying</option><option value="trialing">On trial</option>
            </select>
          </div>
          <button onClick={() => setPicked(new Set(reachable.map(s => s.id)))} className="text-xs text-teal-400 hover:underline">Select all {reachable.length} with a number</button>
          {picked.size > 0 && <button onClick={() => setPicked(new Set())} className="text-xs text-gray-400 hover:underline ml-3">Clear</button>}
          <div className="max-h-80 overflow-y-auto divide-y divide-gray-800">
            {shown.map(s => {
              const off = !s.phone || s.optedOut
              return (
                <label key={s.id} className={`flex items-center gap-3 py-2 text-sm ${off ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="checkbox" disabled={off} checked={picked.has(s.id)} onChange={() => toggle(s.id)} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-gray-200 truncate">{s.salon || 'Unnamed salon'}</span>
                    <span className="block text-xs text-gray-500">{s.optedOut ? 'Turned off GlowDesk texts' : s.phone ?? 'No phone number'} · <span className="capitalize">{s.plan}</span></span>
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      </div>

      <AutomaticTexts testNumber={meta.testNumber || 'my number'} />

      <div className="rounded-xl bg-gray-900 border border-gray-800 p-5">
        <p className="text-sm font-semibold text-white mb-3">Sent from GlowDesk</p>
        {logs.length === 0 ? <p className="text-sm text-gray-500">Nothing sent yet.</p> : (
          <div className="divide-y divide-gray-800">
            {logs.map(l => (
              <div key={l.id} className="py-2.5 flex gap-4 text-sm">
                <span className="w-32 shrink-0 text-xs text-gray-500">{new Date(l.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="w-36 shrink-0 text-xs text-gray-400">{KIND_LABEL[l.kind] ?? l.kind}<br />{l.to}</span>
                <span className="flex-1 text-gray-300">{l.message}</span>
                <span className={`text-xs shrink-0 ${l.status === 'sent' ? 'text-green-400' : l.status === 'failed' ? 'text-red-400' : 'text-gray-500'}`} title={l.error ?? ''}>{l.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
