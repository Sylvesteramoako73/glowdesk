'use client'
import { useEffect, useRef, useState } from 'react'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import { storage } from '@/lib/firebase'
import { updateSalonSettings, getSalonSettings } from '@/lib/actions/settings'
import { BRAND_COLORS, BOOKING_AMENITIES, DEFAULT_BRAND_COLOR } from '@/lib/booking-page'
import { ImagePlus, Loader2, Check, ExternalLink, Trash2 } from 'lucide-react'

const BOOKING_APP_URL = process.env.NEXT_PUBLIC_BOOKING_APP_URL ?? 'https://book.glowdeskapp.online'

type Form = {
  logoUrl: string; coverImageUrl: string; about: string; brandColor: string; whatsappNumber: string
  instagramUrl: string; tiktokUrl: string; facebookUrl: string; amenities: string[]
  shopEnabled: boolean; giftCardsEnabled: boolean
}

const inputCls = 'w-full h-10 px-3 border border-gray-200 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-teal-500'

/** How the salon's public booking page looks: logo, cover photo, colour, about text, socials and what it offers. */
export function BookingPageSection() {
  const [tenantId, setTenantId] = useState<string | null>(null)
  const [slug, setSlug] = useState<string | null>(null)
  const [gallery, setGallery] = useState<string[]>([])
  const [form, setForm] = useState<Form>({
    logoUrl: '', coverImageUrl: '', about: '', brandColor: DEFAULT_BRAND_COLOR, whatsappNumber: '',
    instagramUrl: '', tiktokUrl: '', facebookUrl: '', amenities: [], shopEnabled: true, giftCardsEnabled: true,
  })
  const [loaded, setLoaded] = useState(false)
  const [uploading, setUploading] = useState<'' | 'logo' | 'cover'>('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const logoInput = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    Promise.all([fetch('/api/tenant').then(r => (r.ok ? r.json() : null)), getSalonSettings()]).then(([t, s]) => {
      setTenantId(t?.tenantId ?? t?.id ?? null)
      setSlug(t?.slug ?? null)
      setGallery(s.galleryImages ?? [])
      setForm({
        logoUrl: s.logoUrl ?? '', coverImageUrl: s.coverImageUrl ?? '', about: s.about ?? '',
        brandColor: s.brandColor ?? DEFAULT_BRAND_COLOR, whatsappNumber: s.whatsappNumber ?? '',
        instagramUrl: s.instagramUrl ?? '', tiktokUrl: s.tiktokUrl ?? '', facebookUrl: s.facebookUrl ?? '',
        amenities: s.amenities ?? [], shopEnabled: s.shopEnabled !== false, giftCardsEnabled: s.giftCardsEnabled !== false,
      })
      setLoaded(true)
    })
  }, [])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm(f => ({ ...f, [k]: v })); setSaved(false) }

  async function upload(kind: 'logo' | 'cover', file?: File) {
    if (!file || !tenantId) return
    if (!file.type.startsWith('image/')) { setError('Please choose an image file.'); return }
    if (file.size > 5 * 1024 * 1024) { setError('Please choose an image under 5 MB.'); return }
    setUploading(kind); setError('')
    try {
      const path = `tenants/${tenantId}/branding/${kind}-${Date.now()}-${file.name.replace(/\s+/g, '-')}`
      const r = storageRef(storage, path)
      await uploadBytes(r, file)
      set(kind === 'logo' ? 'logoUrl' : 'coverImageUrl', await getDownloadURL(r))
    } catch {
      setError('The upload did not go through. Please try again.')
    }
    setUploading('')
  }

  async function save() {
    setSaving(true); setError('')
    const clean = (u: string) => {
      const t = u.trim()
      if (!t) return ''
      return /^https?:\/\//i.test(t) ? t : `https://${t}`
    }
    try {
      await updateSalonSettings({
        logoUrl: form.logoUrl, coverImageUrl: form.coverImageUrl, about: form.about.trim().slice(0, 1200),
        brandColor: form.brandColor, whatsappNumber: form.whatsappNumber.trim(),
        instagramUrl: clean(form.instagramUrl), tiktokUrl: clean(form.tiktokUrl), facebookUrl: clean(form.facebookUrl),
        amenities: form.amenities, shopEnabled: form.shopEnabled, giftCardsEnabled: form.giftCardsEnabled,
      })
      setSaved(true)
    } catch (e: any) {
      setError(e?.message ?? 'Could not save. Please try again.')
    }
    setSaving(false)
  }

  if (!loaded) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>

  return (
    <div className="space-y-6">
      {slug && (
        <a href={`${BOOKING_APP_URL}/${slug}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-600 hover:underline">
          View your booking page <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}

      {/* Logo and cover */}
      <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
        <div>
          <p className="mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">Logo</p>
          <button type="button" onClick={() => logoInput.current?.click()} disabled={!tenantId}
            className="flex h-28 w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 hover:border-teal-400 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900">
            {uploading === 'logo' ? <Loader2 className="h-5 w-5 animate-spin text-teal-500" />
              // eslint-disable-next-line @next/next/no-img-element
              : form.logoUrl ? <img src={form.logoUrl} alt="Logo" className="max-h-20 max-w-[130px] object-contain" />
              : <span className="text-center text-xs text-gray-400"><ImagePlus className="mx-auto mb-1 h-5 w-5" />Add logo</span>}
          </button>
          {form.logoUrl && <button type="button" onClick={() => set('logoUrl', '')} className="mt-1 flex items-center gap-1 text-xs text-gray-500 hover:text-red-600"><Trash2 className="h-3 w-3" /> Remove</button>}
          <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={e => upload('logo', e.target.files?.[0])} />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">Cover photo</p>
          <button type="button" onClick={() => coverInput.current?.click()} disabled={!tenantId}
            className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 hover:border-teal-400 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900">
            {uploading === 'cover' ? <Loader2 className="h-5 w-5 animate-spin text-teal-500" />
              // eslint-disable-next-line @next/next/no-img-element
              : form.coverImageUrl ? <img src={form.coverImageUrl} alt="Cover" className="absolute inset-0 h-full w-full object-cover" />
              : <span className="text-center text-xs text-gray-400"><ImagePlus className="mx-auto mb-1 h-5 w-5" />Add a wide photo of your salon</span>}
          </button>
          <input ref={coverInput} type="file" accept="image/*" className="hidden" onChange={e => upload('cover', e.target.files?.[0])} />
          {gallery.length > 0 && (
            <div className="mt-2">
              <p className="mb-1 text-xs text-gray-500">Or use one of your gallery photos</p>
              <div className="flex gap-1.5 overflow-x-auto">
                {gallery.map(u => (
                  <button key={u} type="button" onClick={() => set('coverImageUrl', u)}
                    className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 ${form.coverImageUrl === u ? 'border-teal-500' : 'border-transparent'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-1 text-xs text-gray-400">With no cover photo, your first gallery photo is used.</p>
        </div>
      </div>

      {/* Colour */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">Button colour</p>
        <div className="flex flex-wrap gap-2">
          {BRAND_COLORS.map(c => (
            <button key={c.hex} type="button" onClick={() => set('brandColor', c.hex)} title={c.name} aria-label={c.name}
              className="flex h-9 w-9 items-center justify-center rounded-full ring-offset-2 dark:ring-offset-gray-900"
              style={{ background: c.hex, boxShadow: form.brandColor === c.hex ? `0 0 0 2px white, 0 0 0 4px ${c.hex}` : undefined }}>
              {form.brandColor === c.hex && <Check className="h-4 w-4 text-white" />}
            </button>
          ))}
        </div>
      </div>

      {/* About */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">About your salon</p>
        <textarea value={form.about} onChange={e => set('about', e.target.value)} rows={4} maxLength={1200}
          placeholder="What you do, what makes a visit special, and anything clients should know before they come"
          className={`${inputCls} h-auto py-2.5`} />
      </div>

      {/* Contacts and socials */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">WhatsApp number</span>
          <input value={form.whatsappNumber} onChange={e => set('whatsappNumber', e.target.value)} placeholder="024 000 0000" className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">Instagram link</span>
          <input value={form.instagramUrl} onChange={e => set('instagramUrl', e.target.value)} placeholder="instagram.com/yoursalon" className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">TikTok link</span>
          <input value={form.tiktokUrl} onChange={e => set('tiktokUrl', e.target.value)} placeholder="tiktok.com/@yoursalon" className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300">Facebook link</span>
          <input value={form.facebookUrl} onChange={e => set('facebookUrl', e.target.value)} placeholder="facebook.com/yoursalon" className={inputCls} />
        </label>
      </div>

      {/* Amenities */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">What you offer</p>
        <div className="flex flex-wrap gap-2">
          {BOOKING_AMENITIES.map(a => {
            const on = form.amenities.includes(a.key)
            return (
              <button key={a.key} type="button"
                onClick={() => set('amenities', on ? form.amenities.filter(k => k !== a.key) : [...form.amenities, a.key])}
                className={`h-8 rounded-full border px-3 text-xs font-medium transition ${on ? 'border-teal-600 bg-teal-50 text-teal-700 dark:bg-teal-950' : 'border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300'}`}>
                {on && <Check className="mr-1 inline h-3 w-3" />}{a.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Pages */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">Pages on your booking site</p>
        <label className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={form.giftCardsEnabled} onChange={e => set('giftCardsEnabled', e.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-600" />
          <span>Gift cards<span className="block text-xs text-gray-500">Clients can buy gift cards online once your deposit account is connected. Cards appear under Gift Cards.</span></span>
        </label>
        <label className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300">
          <input type="checkbox" checked={form.shopEnabled} onChange={e => set('shopEnabled', e.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-600" />
          <span>Shop<span className="block text-xs text-gray-500">Shows your products with a selling price. Clients order on WhatsApp and pay at the salon.</span></span>
        </label>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="button" onClick={save} disabled={saving || !!uploading}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-600 px-4 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : null}
        {saved ? 'Saved' : 'Save booking page'}
      </button>
    </div>
  )
}
