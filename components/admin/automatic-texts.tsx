'use client'
import { useEffect, useState } from 'react'
import { Loader2, FlaskConical, RotateCcw } from 'lucide-react'

type Notice = { kind: string; label: string; when: string; text: string; defaultText: string; enabled: boolean; edited: boolean; vars: string[] }

/** Each automatic text GlowDesk sends to salon owners: switch it on or off, change its words, or test it. */
export function AutomaticTexts({ testNumber }: { testNumber: string }) {
  const [list, setList]   = useState<Notice[]>([])
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [busy, setBusy]   = useState<string | null>(null)
  const [note, setNote]   = useState<Record<string, { ok: boolean; text: string }>>({})

  useEffect(() => { fetch('/api/admin/notices').then(r => r.ok ? r.json() : null).then(j => j && setList(j.notices)) }, [])

  async function save(kind: string, patch: { enabled?: boolean; text?: string | null }) {
    setBusy(kind)
    const r = await fetch('/api/admin/notices', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, ...patch }) })
    const j = await r.json().catch(() => ({}))
    if (r.ok) { setList(j.notices); setDraft(d => { const n = { ...d }; delete n[kind]; return n }); setNote(n => ({ ...n, [kind]: { ok: true, text: 'Saved' } })) }
    else setNote(n => ({ ...n, [kind]: { ok: false, text: j.error ?? 'Could not save' } }))
    setBusy(null)
  }

  async function test(kind: string) {
    setBusy(kind)
    const r = await fetch('/api/admin/notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
    const j = await r.json().catch(() => ({}))
    setNote(n => ({ ...n, [kind]: r.ok ? { ok: true, text: `Test sent to ${testNumber}` } : { ok: false, text: j.error ?? 'Test failed' } }))
    setBusy(null)
  }

  return (
    <div className="rounded-xl bg-gray-900 border border-gray-800 p-5 space-y-4">
      <div>
        <p className="text-sm font-semibold text-white">Automatic texts</p>
        <p className="text-xs text-gray-500 mt-1">Sent from GlowDesk to salon owners only, never to their clients. Each goes once, never during quiet hours (9 PM to 8 AM), and not to owners who turned GlowDesk texts off. Save your wording before testing it.</p>
      </div>
      <div className="divide-y divide-gray-800">
        {list.map(n => {
          const value = draft[n.kind] ?? n.text
          const dirty = draft[n.kind] !== undefined && draft[n.kind] !== n.text
          return (
            <div key={n.kind} className="py-4 space-y-2">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-100">{n.label}</p>
                  <p className="text-xs text-gray-500">{n.when}</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-300 shrink-0 cursor-pointer">
                  <input type="checkbox" checked={n.enabled} disabled={busy === n.kind} onChange={e => save(n.kind, { enabled: e.target.checked })} />
                  {n.enabled ? 'On' : 'Off'}
                </label>
              </div>
              <textarea
                value={value} rows={2} maxLength={480}
                onChange={e => setDraft(d => ({ ...d, [n.kind]: e.target.value }))}
                className="w-full rounded-lg bg-gray-950 border border-gray-700 px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-teal-500"
              />
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-gray-500">{value.length} characters{n.vars.length ? ` · fills in ${n.vars.map(v => `{{${v}}}`).join(' ')}` : ''}</span>
                {dirty && <button onClick={() => save(n.kind, { text: value })} disabled={busy === n.kind} className="px-3 py-1 rounded-md bg-white text-gray-900 font-semibold">Save</button>}
                {n.edited && !dirty && <button onClick={() => save(n.kind, { text: null })} disabled={busy === n.kind} className="inline-flex items-center gap-1 text-gray-400 hover:text-white"><RotateCcw className="h-3 w-3" /> Use default</button>}
                <button onClick={() => test(n.kind)} disabled={busy === n.kind || dirty} className="inline-flex items-center gap-1 text-teal-400 hover:underline disabled:opacity-50">
                  {busy === n.kind ? <Loader2 className="h-3 w-3 animate-spin" /> : <FlaskConical className="h-3 w-3" />} Test to {testNumber}
                </button>
                {note[n.kind] && <span className={note[n.kind].ok ? 'text-green-400' : 'text-red-400'}>{note[n.kind].text}</span>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
