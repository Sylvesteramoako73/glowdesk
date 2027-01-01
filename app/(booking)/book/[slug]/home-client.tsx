'use client'
import { useEffect, useMemo, useState } from 'react'
import { Phone, MessageCircle, MapPin, Share2, Search, Plus, X, ChevronLeft, ChevronRight, ChevronDown, Menu } from 'lucide-react'
import type { Service } from '@/lib/types'
import type { ServicePackage } from '@/lib/actions/packages'
import { money, durationLabel } from '@/lib/booking-page'
import { cn } from '@/lib/utils'

const ACCENT = 'var(--bp-accent)'

// ── Header ──────────────────────────────────────────────────────────────────

export function SalonHeader({ salonName, logoUrl, sections, bookHref, base = '', links = [], current = '' }: {
  salonName: string; logoUrl?: string; sections: { id: string; label: string }[]; bookHref: string
  base?: string                              // salon page path when this header sits on another page
  links?: { href: string; label: string }[]  // Gift cards, Shop
  current?: string                           // label of the page we are on
}) {
  const [active, setActive] = useState(current)
  const [menu, setMenu] = useState(false)
  const all = [
    ...sections.map(s => ({ key: s.label, href: `${base}#${s.id}`, label: s.label })),
    ...links.map(l => ({ key: l.label, href: l.href, label: l.label })),
  ]

  // Underline the section that is on screen
  useEffect(() => {
    if (base) return
    const els = sections.map(s => document.getElementById(s.id)).filter(Boolean) as HTMLElement[]
    const obs = new IntersectionObserver(entries => {
      const vis = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (vis[0]) setActive(sections.find(x => x.id === vis[0].target.id)?.label ?? '')
    }, { rootMargin: '-80px 0px -55% 0px' })
    els.forEach(el => obs.observe(el))
    return () => obs.disconnect()
  }, [sections, base])

  return (
    <header className="sticky top-0 z-40 border-b border-black/5 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:h-[72px] sm:px-6">
        <a href={base || '#top'} className="flex min-w-0 items-center gap-3">
          {logoUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logoUrl} alt={salonName} className="h-9 w-auto max-w-[160px] object-contain sm:h-10" />
            : <span className="truncate text-lg font-bold tracking-tight sm:text-xl">{salonName}</span>}
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-6 md:flex lg:gap-8">
          {all.map(s => (
            <a key={s.key} href={s.href}
              className={cn('relative whitespace-nowrap py-6 text-[15px] text-[#5A5A5A] transition hover:text-[#1A1A1A]',
                active === s.key && 'text-[#1A1A1A]')}>
              {s.label}
              {active === s.key && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#1A1A1A]" />}
            </a>
          ))}
          <a href={bookHref} className="flex h-11 items-center rounded-xl px-5 text-[15px] font-semibold text-white transition hover:opacity-90" style={{ background: ACCENT }}>
            Book now
          </a>
        </nav>
        <button onClick={() => setMenu(m => !m)} aria-label="Menu"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EFEFF0] md:hidden">
          {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {menu && (
        <nav className="border-t border-black/5 bg-white px-4 pb-4 md:hidden">
          {all.map(s => (
            <a key={s.key} href={s.href} onClick={() => setMenu(false)} className="block border-b border-[#EFEFF0] py-3.5 text-[15px] font-medium">{s.label}</a>
          ))}
          <a href={bookHref} className="mt-4 flex h-12 items-center justify-center rounded-2xl font-semibold text-white" style={{ background: ACCENT }}>Book now</a>
        </nav>
      )}
    </header>
  )
}

// ── Call, WhatsApp, Directions, Share ───────────────────────────────────────

export function HeroActions({ salonName, phone, whatsapp, hasAddress, variant }: {
  salonName: string; phone?: string; whatsapp?: string; hasAddress: boolean; variant: 'desktop' | 'mobile'
}) {
  const [copied, setCopied] = useState(false)

  async function share() {
    const url = window.location.href.split('#')[0]
    try {
      if (navigator.share) { await navigator.share({ title: salonName, url }); return }
      await navigator.clipboard.writeText(url)
      setCopied(true); setTimeout(() => setCopied(false), 2000)
    } catch { /* closed the share sheet */ }
  }

  const items = [
    phone && { key: 'call', label: 'Call', Icon: Phone, href: `tel:${phone}` },
    whatsapp && { key: 'wa', label: 'WhatsApp', Icon: MessageCircle, href: whatsapp, external: true },
    hasAddress && { key: 'dir', label: 'Directions', Icon: MapPin, href: '#location' },
  ].filter(Boolean) as { key: string; label: string; Icon: typeof Phone; href: string; external?: boolean }[]

  if (variant === 'desktop') {
    return (
      <div className="hidden shrink-0 gap-2 md:flex">
        {items.map(({ key, label, Icon, href, external }) => (
          <a key={key} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            className="flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-white/20 px-5 text-[15px] font-medium text-white backdrop-blur-md transition hover:bg-white/30">
            <Icon className="h-[18px] w-[18px]" />{label}
          </a>
        ))}
        <button onClick={share} className="flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-white/20 px-5 text-[15px] font-medium text-white backdrop-blur-md transition hover:bg-white/30">
          <Share2 className="h-[18px] w-[18px]" />{copied ? 'Link copied' : 'Share'}
        </button>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-4 gap-2">
      {items.map(({ key, label, Icon, href, external }) => (
        <a key={key} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3.5 text-[13px] font-medium">
          <Icon className="h-5 w-5" />{label}
        </a>
      ))}
      <button onClick={share} className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3.5 text-[13px] font-medium">
        <Share2 className="h-5 w-5" />{copied ? 'Copied' : 'Share'}
      </button>
    </div>
  )
}

// ── Services ────────────────────────────────────────────────────────────────

const PACKAGES = 'Packages'
const SHOW_FIRST = 6

export function ServicesBrowser({ services, packages, bookHref }: {
  services: Service[]; packages: ServicePackage[]; bookHref: string
}) {
  const categories = useMemo(() => {
    const cats = [...new Set(services.map(s => s.category || 'Other'))]
    return packages.length ? [PACKAGES, ...cats] : cats
  }, [services, packages])
  const [cat, setCat] = useState(categories[0] ?? '')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [allCats, setAllCats] = useState(false)

  if (services.length === 0) {
    return (
      <div>
        <h2 className="mb-5 text-2xl font-bold tracking-tight sm:text-[28px]">Services</h2>
        <div className="rounded-3xl bg-white p-10 text-center text-[15px] text-[#6B6B6B]">
          The salon has not listed its services yet. Call or WhatsApp them to book.
        </div>
      </div>
    )
  }

  const q = query.trim().toLowerCase()
  const rows: { id: string; name: string; sub: string; description?: string | null; href: string }[] = q
    ? services.filter(s => s.name.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q))
        .map(s => ({ id: s.id, name: s.name, sub: `${money(s.price)} · ${durationLabel(s.duration)}`, description: s.description, href: `${bookHref}?services=${s.id}` }))
    : cat === PACKAGES
      ? packages.map(p => ({
          id: p.id, name: p.name,
          sub: `${money(p.price)} · ${durationLabel(p.totalDuration || 0)}`,
          description: p.items.map(i => i.serviceName).join(', '),
          href: `${bookHref}?services=${p.items.map(i => i.serviceId).join(',')}`,
        }))
      : services.filter(s => (s.category || 'Other') === cat)
          .map(s => ({ id: s.id, name: s.name, sub: `${money(s.price)} · ${durationLabel(s.duration)}`, description: s.description, href: `${bookHref}?services=${s.id}` }))

  const visible = showAll || q ? rows : rows.slice(0, SHOW_FIRST)

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold tracking-tight sm:text-[28px]">Services</h2>
        <div className="flex gap-2">
          <button onClick={() => { setSearching(s => !s); setQuery('') }} aria-label="Search services"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-[#F7F7F8]">
            {searching ? <X className="h-[18px] w-[18px]" /> : <Search className="h-[18px] w-[18px]" />}
          </button>
          {categories.length > 4 && (
            <button onClick={() => setAllCats(a => !a)} aria-label="Show all categories"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-[#F7F7F8] md:hidden">
              <ChevronDown className={cn('h-[18px] w-[18px] transition', allCats && 'rotate-180')} />
            </button>
          )}
        </div>
      </div>

      {searching && (
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#8A8A8A]" />
          <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Search services"
            className="h-12 w-full rounded-2xl border border-black/10 bg-white pl-11 pr-4 text-[15px] outline-none focus:border-black/30" />
        </div>
      )}

      {!q && (
        <div role="group" aria-label="Categories"
          className={cn('mb-4 flex gap-2', allCats ? 'flex-wrap' : 'overflow-x-auto pb-1 md:flex-wrap md:overflow-visible',
            '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden')}>
          {categories.map(c => (
            <button key={c} onClick={() => { setCat(c); setShowAll(false) }} aria-pressed={cat === c}
              className={cn('h-11 shrink-0 whitespace-nowrap rounded-full px-4 text-[15px] transition',
                cat === c ? 'bg-[#1A1A1A] font-medium text-white' : 'bg-white hover:bg-[#F7F7F8]')}>
              {c}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-3xl bg-white">
        {visible.length === 0 && <p className="p-8 text-center text-[15px] text-[#6B6B6B]">No services match that search.</p>}
        <ul className="divide-y divide-[#EFEFF0]">
          {visible.map(r => (
            <li key={r.id}>
              <a href={r.href} className="group flex items-center gap-4 px-5 py-4 transition hover:bg-[#FAFAFA] sm:px-6">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium sm:text-base">{r.name}</p>
                  <p className="mt-0.5 text-sm text-[#6B6B6B]">{r.sub}</p>
                  {r.description && <p className="mt-1 line-clamp-1 text-[13px] text-[#8A8A8A]">{r.description}</p>}
                </div>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EFEFF0] transition group-hover:bg-[#E4E4E6]" aria-label={`Book ${r.name}`}>
                  <Plus className="h-5 w-5" />
                </span>
              </a>
            </li>
          ))}
        </ul>
        {!q && rows.length > SHOW_FIRST && (
          <button onClick={() => setShowAll(s => !s)} className="flex w-full items-center justify-center gap-1 border-t border-[#EFEFF0] py-4 text-[15px] font-semibold">
            {showAll ? 'Show fewer' : `See all ${rows.length}`}
            <ChevronRight className={cn('h-4 w-4 transition', showAll && '-rotate-90')} />
          </button>
        )}
      </div>
    </div>
  )
}

// ── Gallery ─────────────────────────────────────────────────────────────────

export function GalleryGrid({ images, salonName }: { images: string[]; salonName: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  const shown = all ? images : images.slice(0, 8)

  useEffect(() => {
    if (open === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen(i => (i === null ? null : (i + 1) % images.length))
      if (e.key === 'ArrowLeft') setOpen(i => (i === null ? null : (i - 1 + images.length) % images.length))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, images.length])

  return (
    <>
      <ul aria-label="Photos" className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3">
        {shown.map((url, i) => (
          <li key={url + i}>
            <button onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1} of ${images.length}`}
              className="block aspect-square w-full overflow-hidden rounded-2xl bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`${salonName} photo ${i + 1}`} loading="lazy" className="h-full w-full object-cover transition duration-300 hover:scale-105" />
            </button>
          </li>
        ))}
      </ul>
      {images.length > 8 && (
        <button onClick={() => setAll(a => !a)} className="mt-4 flex h-11 items-center rounded-full bg-white px-5 text-[15px] font-semibold">
          {all ? 'Show fewer photos' : `See all ${images.length} photos`}
        </button>
      )}

      {open !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={() => setOpen(null)} role="dialog" aria-label="Photo">
          <button onClick={e => { e.stopPropagation(); setOpen((open - 1 + images.length) % images.length) }} aria-label="Previous photo"
            className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <ChevronLeft className="h-6 w-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={images[open]} alt={`${salonName} photo ${open + 1}`} onClick={e => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-2xl object-contain" />
          <button onClick={e => { e.stopPropagation(); setOpen((open + 1) % images.length) }} aria-label="Next photo"
            className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <ChevronRight className="h-6 w-6" />
          </button>
          <button onClick={() => setOpen(null)} aria-label="Close" className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <X className="h-5 w-5" />
          </button>
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 text-sm text-white/70">{open + 1} of {images.length}</span>
        </div>
      )}
    </>
  )
}
