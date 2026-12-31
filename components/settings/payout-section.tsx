'use client'
import { useState, useEffect, useMemo } from 'react'
import { Smartphone, Landmark, CheckCircle, AlertCircle, Loader2, ShieldCheck } from 'lucide-react'
import {
  getSalonSettings, getSettlementBanks, checkSettlementAccount, saveSettlementAccount, getDepositSplit,
} from '@/lib/actions/settings'

type Bank = { code: string; name: string; type: 'mobile_money' | 'bank' }

type Connected = {
  type: 'mobile_money' | 'bank'
  bankName: string
  last4: string
  accountName: string | null
}

/**
 * Where online booking deposits go. GlowDesk connects the salon's own bank or MoMo account
 * as a Paystack subaccount, so each deposit is split at payment time and settles straight
 * to the salon, with no manual transfers.
 */
export function PayoutSection() {
  const [loading, setLoading]     = useState(true)
  const [banks, setBanks]         = useState<Bank[]>([])
  const [banksError, setBanksErr] = useState('')
  const [connected, setConnected] = useState<Connected | null>(null)
  const [legacyMomo, setLegacy]   = useState(false)
  const [editing, setEditing]     = useState(false)

  const [type, setType]           = useState<'mobile_money' | 'bank'>('mobile_money')
  const [bankCode, setBankCode]   = useState('')
  const [accountNumber, setAcct]  = useState('')
  const [checkedName, setChecked] = useState<string | null>(null)
  const [checking, setChecking]   = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving]       = useState(false)
  const [result, setResult]       = useState<{ ok: boolean; msg: string } | null>(null)
  const [platformPct, setPct]     = useState<number | null>(null)

  useEffect(() => {
    getDepositSplit().then(r => setPct(r.platformPercent)).catch(() => {})
    Promise.all([
      getSalonSettings(),
      getSettlementBanks().catch(() => { setBanksErr('Could not load banks right now. Please try again shortly.'); return [] as Bank[] }),
    ]).then(([s, list]) => {
      setBanks(list)
      if (s.paystackSubaccountCode && s.settlementBankName) {
        setConnected({
          type:        s.settlementType ?? 'mobile_money',
          bankName:    s.settlementBankName,
          last4:       s.settlementAccountLast4 ?? '',
          accountName: s.settlementAccountName ?? null,
        })
      } else {
        setEditing(true)
        if (s.paystackRecipientCode) setLegacy(true)
      }
      setLoading(false)
    })
  }, [])

  const options = useMemo(() => banks.filter(b => b.type === type), [banks, type])

  useEffect(() => { setBankCode(''); setChecked(null); setConfirmed(false) }, [type])

  async function handleCheck() {
    if (!bankCode || !accountNumber.trim()) return
    setChecking(true); setResult(null); setChecked(null); setConfirmed(false)
    const r = await checkSettlementAccount({ bankCode, accountNumber: accountNumber.trim() })
    if (r.error) setResult({ ok: false, msg: r.error })
    else setChecked(r.name ?? '')
    setChecking(false)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!bankCode || !accountNumber.trim() || !confirmed) return
    setSaving(true); setResult(null)
    const r = await saveSettlementAccount({ bankCode, accountNumber: accountNumber.trim() })
    if (r.success) {
      const bank = banks.find(b => b.code === bankCode)
      setConnected({
        type, bankName: bank?.name ?? '', last4: accountNumber.trim().slice(-4),
        accountName: r.accountName ?? checkedName ?? null,
      })
      setEditing(false); setLegacy(false)
      setResult({ ok: true, msg: 'Connected. Online booking deposits will now go straight to this account.' })
    } else {
      setResult({ ok: false, msg: r.error ?? 'Paystack could not connect this account. Please check the details and try again.' })
    }
    setSaving(false)
  }

  if (loading) return <div className="h-24 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>

  return (
    <div className="space-y-4">
      {connected && !editing && (
        <div className="flex items-start justify-between gap-3 px-4 py-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl text-sm text-green-800 dark:text-green-300">
          <div className="flex items-start gap-2.5">
            <CheckCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Deposits go straight to your {connected.type === 'mobile_money' ? 'MoMo wallet' : 'bank account'}</p>
              <p className="text-xs mt-0.5">
                {connected.bankName}{connected.last4 ? ` ending ${connected.last4}` : ''}{connected.accountName ? ` · ${connected.accountName}` : ''}
              </p>
              <p className="text-xs mt-1 text-green-700 dark:text-green-400">
                {platformPct ? `You get ${100 - platformPct}% of each deposit; clients pay the Paystack fee. ` : ''}Paystack usually pays out the next working day.
              </p>
            </div>
          </div>
          <button type="button" onClick={() => { setEditing(true); setResult(null) }} className="text-xs font-semibold underline shrink-0">Change</button>
        </div>
      )}

      {legacyMomo && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-sm text-amber-800 dark:text-amber-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          You are on the older MoMo setup. Connect your account below so deposits settle straight to you.
        </div>
      )}

      {!connected && !legacyMomo && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl text-sm text-gray-700 dark:text-gray-300">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
          Clients can pay a deposit when they book online once you connect where you want to be paid.
        </div>
      )}

      {editing && (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {([['mobile_money', 'Mobile Money', Smartphone], ['bank', 'Bank account', Landmark]] as const).map(([v, label, Icon]) => (
              <button
                key={v} type="button" onClick={() => setType(v)}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium ${type === v
                  ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
                  : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'}`}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          <div>
            <label className="form-label">{type === 'mobile_money' ? 'Mobile network' : 'Bank'}</label>
            <select className="form-input" value={bankCode} onChange={e => { setBankCode(e.target.value); setChecked(null); setConfirmed(false) }} required>
              <option value="">{options.length ? 'Choose one' : 'None available'}</option>
              {options.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
            {banksError && <p className="text-xs text-red-600 mt-1.5">{banksError}</p>}
          </div>

          <div>
            <label className="form-label">{type === 'mobile_money' ? 'MoMo number' : 'Account number'}</label>
            <input
              className="form-input" inputMode="numeric"
              placeholder={type === 'mobile_money' ? 'e.g. 0244123456' : 'e.g. 1441000123456'}
              value={accountNumber}
              onChange={e => { setAcct(e.target.value); setChecked(null); setConfirmed(false) }}
              required
            />
          </div>

          {checkedName === null ? (
            <button type="button" onClick={handleCheck} disabled={checking || !bankCode || !accountNumber.trim()} className="btn-secondary disabled:opacity-50">
              {checking ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking…</> : 'Check account name'}
            </button>
          ) : (
            <label className="flex items-start gap-2.5 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 text-sm">
              <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
              <span>
                {checkedName
                  ? <>This account is registered to <strong>{checkedName}</strong>. Deposits should go here.</>
                  : <>Paystack could not show the name for this account. I have checked the number and deposits should go here.</>}
              </span>
            </label>
          )}

          {result && (
            <div className={`flex items-start gap-2.5 px-4 py-3 rounded-xl text-sm border ${result.ok
              ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400'
              : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400'}`}>
              {result.ok ? <CheckCircle className="h-4 w-4 shrink-0 mt-0.5" /> : <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
              {result.msg}
            </div>
          )}

          <p className="text-xs text-gray-500">
            Paystack checks these details. You receive {platformPct ? `${100 - platformPct}%` : 'all'} of each deposit
            {platformPct ? `, after GlowDesk's ${platformPct}% service fee` : ''}. Clients pay Paystack&apos;s processing fee on top, so nothing else comes out of your share.
          </p>

          <div className="flex gap-2">
            <button type="submit" disabled={saving || !confirmed} className="btn-primary disabled:opacity-50">
              {saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Connecting…</> : connected ? 'Save new account' : 'Connect account'}
            </button>
            {connected && (
              <button type="button" onClick={() => { setEditing(false); setResult(null) }} className="btn-secondary">Cancel</button>
            )}
          </div>
        </form>
      )}

      {result && !editing && result.ok && (
        <p className="text-sm text-green-700 dark:text-green-400">{result.msg}</p>
      )}
    </div>
  )
}
