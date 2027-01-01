import { notFound } from 'next/navigation'
import { Clock, MapPin, Phone, Mail, Navigation, CheckCircle2, Instagram, Facebook, Music2, MessageCircle, Gift, ShoppingBag, ChevronRight, Image as ImageIcon } from 'lucide-react'
import { getPublicSalonData } from '@/lib/actions/public-booking'
import {
  BOOKING_AMENITIES, DAY_KEYS, capitalise, fmt12, accraNow, dayKeyOf, openStatus,
  safeBrandColor, softTint, whatsappLink, mapsSearchLink, mapsDirectionsLink, safeUrl,
} from '@/lib/booking-page'
import { DEFAULT_WORKING_HOURS } from '@/lib/types'
import { SalonHeader, HeroActions, ServicesBrowser, GalleryGrid } from './home-client'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) return { title: 'Salon not found' }
  const cover = data.settings.coverImageUrl || data.settings.galleryImages?.[0]
  return {
    title: `${data.salonName} | Book online`,
    description: data.settings.tagline || `Book your next appointment at ${data.salonName}. Choose your services, pick a time and you are booked.`,
    openGraph: cover ? { images: [cover] } : undefined,
  }
}

// Monday first, the way salons list their week
const WEEK = [...DAY_KEYS.slice(1), DAY_KEYS[0]]

export default async function SalonPage({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) notFound()

  const { salonName, settings, services, packages, depositsEnabled, products } = data
  const slug     = params.slug
  const accent   = safeBrandColor(settings.brandColor)
  const soft     = softTint(accent)
  const hours    = settings.workingHours ?? DEFAULT_WORKING_HOURS
  const status   = openStatus(hours)
  const todayKey = dayKeyOf(accraNow().date)
  const gallery  = (settings.galleryImages ?? []).map(safeUrl).filter(Boolean)
  const cover    = safeUrl(settings.coverImageUrl) || gallery[0] || ''
  const bookHref = `/book/${slug}/appointment`
  const wa       = whatsappLink(settings.whatsappNumber)
  const about    = settings.about || settings.tagline || ''
  const depositPct = depositsEnabled ? (settings.depositPct ?? 0) : 0
  const amenities  = BOOKING_AMENITIES.filter(a => (settings.amenities ?? []).includes(a.key))
  const socials = [
    safeUrl(settings.instagramUrl) && { href: safeUrl(settings.instagramUrl), label: 'Instagram', Icon: Instagram },
    wa && { href: wa, label: 'WhatsApp', Icon: MessageCircle },
    safeUrl(settings.tiktokUrl) && { href: safeUrl(settings.tiktokUrl), label: 'TikTok', Icon: Music2 },
    safeUrl(settings.facebookUrl) && { href: safeUrl(settings.facebookUrl), label: 'Facebook', Icon: Facebook },
  ].filter(Boolean) as { href: string; label: string; Icon: typeof Instagram }[]

  const showGift = settings.giftCardsEnabled !== false
  const showShop = settings.shopEnabled !== false
  const links = [
    ...(showGift ? [{ href: `/book/${slug}/gift`, label: 'Gift cards' }] : []),
    ...(showShop ? [{ href: `/book/${slug}/shop`, label: 'Shop' }] : []),
  ]

  const sections = [
    { id: 'services', label: 'Services' },
    { id: 'gallery', label: 'Gallery' },
    { id: 'about', label: 'About' },
    { id: 'location', label: 'Location' },
  ]

  return (
    <div
      id="top"
      className="min-h-screen bg-[#EFEFF0] text-[#1A1A1A] antialiased"
      style={{ ['--bp-accent' as any]: accent, ['--bp-soft' as any]: soft }}
    >
      <SalonHeader salonName={salonName} logoUrl={safeUrl(settings.logoUrl) || undefined} sections={sections} links={links} bookHref={bookHref} />

      {/* Cover */}
      <section className="relative isolate overflow-hidden bg-[#2A2420]">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 -z-10" style={{ background: `radial-gradient(120% 90% at 80% 0%, ${soft}33, transparent 60%), linear-gradient(160deg, ${accent}, #1A1A1A)` }} />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/25 to-black/10" />
        <div className="mx-auto flex min-h-[420px] max-w-6xl flex-col justify-end px-4 pb-8 pt-24 sm:min-h-[520px] sm:px-6 sm:pb-12">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 max-w-2xl">
              <h1 className="text-4xl font-bold tracking-tight text-white sm:text-6xl">{salonName}</h1>
              {settings.tagline && <p className="mt-3 text-base text-white/85 sm:text-lg">{settings.tagline}</p>}
              <p className="mt-3 flex items-center gap-2 text-sm font-medium text-white sm:text-base">
                <span className={`h-2 w-2 rounded-full ${status.open ? 'bg-emerald-400' : 'bg-white/50'}`} />
                {status.text}
              </p>
            </div>
            <HeroActions salonName={salonName} phone={settings.phone} whatsapp={wa} hasAddress={!!settings.address} variant="desktop" />
          </div>
        </div>
      </section>

      {/* Quick actions as cards on phones */}
      <div className="mx-auto max-w-6xl px-4 pt-4 md:hidden">
        <HeroActions salonName={salonName} phone={settings.phone} whatsapp={wa} hasAddress={!!settings.address} variant="mobile" />
      </div>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 pb-32 pt-8 sm:px-6 md:pb-16 md:pt-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        <main className="min-w-0 space-y-14">
          {/* Services */}
          <section id="services" className="scroll-mt-24">
            <ServicesBrowser services={services} packages={packages} bookHref={bookHref} />
          </section>

          {/* Gift cards and shop */}
          {(showGift || showShop) && (
            <section aria-label="Gift cards and shop">
              <ul className={`grid gap-3 ${showGift && showShop ? 'sm:grid-cols-2' : ''}`}>
                {showGift && (
                  <li>
                    <a href={`/book/${slug}/gift`} className="flex items-center gap-4 rounded-3xl bg-white p-5 transition hover:bg-[#FAFAFA] sm:p-6">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: soft, color: accent }}><Gift className="h-6 w-6" /></span>
                      <span className="min-w-0 flex-1"><span className="block font-semibold">Gift cards</span><span className="block text-sm text-[#6B6B6B]">Send someone a visit to {salonName}</span></span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-[#8A8A8A]" />
                    </a>
                  </li>
                )}
                {showShop && (
                  <li>
                    <a href={`/book/${slug}/shop`} className="flex items-center gap-4 rounded-3xl bg-white p-5 transition hover:bg-[#FAFAFA] sm:p-6">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: soft, color: accent }}><ShoppingBag className="h-6 w-6" /></span>
                      <span className="min-w-0 flex-1"><span className="block font-semibold">Shop</span><span className="block text-sm text-[#6B6B6B]">Products the salon sells</span></span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-[#8A8A8A]" />
                    </a>
                  </li>
                )}
              </ul>
            </section>
          )}

          {/* Gallery */}
          <section id="gallery" className="scroll-mt-24">
            <h2 className="mb-5 text-2xl font-bold tracking-tight sm:text-[28px]">Gallery</h2>
            {gallery.length > 0
              ? <GalleryGrid images={gallery} salonName={salonName} />
              : (
                <div className="flex items-center gap-4 rounded-3xl bg-white p-6 sm:p-8">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: soft, color: accent }}><ImageIcon className="h-6 w-6" /></span>
                  <p className="text-[15px] text-[#3A3A3A]">Photos of {salonName} and its work will show here soon.</p>
                </div>
              )}
          </section>

          {/* About and hours */}
          <section id="about" className="scroll-mt-24">
            <h2 className="mb-5 text-2xl font-bold tracking-tight sm:text-[28px]">About</h2>
            <div className="grid gap-4 rounded-3xl bg-white p-6 sm:p-8 md:grid-cols-2 md:gap-10">
              <p className="whitespace-pre-line text-[15px] leading-7 text-[#3A3A3A]">
                {about || `Welcome to ${salonName}. Choose your services, pick a time that suits you and we will see you soon.`}
              </p>
              <ul className="divide-y divide-[#EFEFF0]">
                {WEEK.map(day => {
                  const h = hours[day]
                  const isToday = day === todayKey
                  return (
                    <li key={day} className={`flex items-center justify-between py-2.5 text-[15px] ${isToday ? 'font-semibold' : ''}`}>
                      <span className="flex items-center gap-2">
                        {capitalise(day)}
                        {isToday && (
                          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: soft, color: accent }}>Today</span>
                        )}
                      </span>
                      <span className={h?.closed ? 'text-[#8A8A8A]' : ''}>
                        {!h || h.closed ? 'Closed' : `${fmt12(h.open)} to ${fmt12(h.close)}`}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>

          {/* Location */}
          <section id="location" className="scroll-mt-24 space-y-4">
              <h2 className="mb-1 text-2xl font-bold tracking-tight sm:text-[28px]">Location</h2>
              {!settings.address && (
                <div className="flex flex-col gap-4 rounded-3xl bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                  <p className="flex items-start gap-3 text-[15px] text-[#3A3A3A]"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#8A8A8A]" />Ask {salonName} for directions when you book.</p>
                  <div className="flex gap-2">
                    {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full bg-[#EFEFF0] px-5 text-sm font-semibold hover:bg-[#E4E4E6]"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
                    {settings.phone && <a href={`tel:${settings.phone}`} className="inline-flex h-11 items-center gap-2 rounded-full bg-[#EFEFF0] px-5 text-sm font-semibold hover:bg-[#E4E4E6]"><Phone className="h-4 w-4" /> Call</a>}
                  </div>
                </div>
              )}
              {settings.address && (
              <div className="overflow-hidden rounded-3xl bg-white">
                <a href={mapsSearchLink(settings.address)} target="_blank" rel="noopener noreferrer" className="block" aria-label={`Open ${salonName} in Google Maps`}>
                  <iframe
                    title={`Map showing ${salonName}`}
                    src={`https://www.google.com/maps?q=${encodeURIComponent(settings.address)}&output=embed`}
                    className="pointer-events-none h-56 w-full border-0 sm:h-72"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </a>
                <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8">
                  <div className="space-y-3 text-[15px]">
                    <p className="flex items-start gap-3"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#8A8A8A]" />{settings.address}</p>
                    {settings.phone && (
                      <a href={`tel:${settings.phone}`} className="flex items-center gap-3 hover:underline"><Phone className="h-5 w-5 shrink-0 text-[#8A8A8A]" />{settings.phone}</a>
                    )}
                    {settings.email && (
                      <a href={`mailto:${settings.email}`} className="flex items-center gap-3 hover:underline"><Mail className="h-5 w-5 shrink-0 text-[#8A8A8A]" />{settings.email}</a>
                    )}
                  </div>
                  <a
                    href={mapsDirectionsLink(settings.address)} target="_blank" rel="noopener noreferrer"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#EFEFF0] px-5 text-sm font-semibold hover:bg-[#E4E4E6]"
                  >
                    <Navigation className="h-4 w-4" /> Get directions
                  </a>
                </div>
              </div>
              )}

              {(depositPct > 0 || amenities.length > 0) && (
                <div className="rounded-3xl bg-white p-6 sm:p-8">
                  <h3 className="mb-4 text-base font-semibold">Good to know</h3>
                  <ul className="grid gap-x-6 gap-y-3 text-[15px] text-[#3A3A3A] sm:grid-cols-2 lg:grid-cols-3">
                    {depositPct > 0 && (
                      <li className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" style={{ color: accent }} />Confirmed once your deposit is paid</li>
                    )}
                    {amenities.map(a => (
                      <li key={a.key} className="flex items-start gap-2.5"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#8A8A8A]" />{a.label}</li>
                    ))}
                  </ul>
                </div>
              )}
          </section>
        </main>

        {/* Booking card, follows you down the page on larger screens */}
        <aside className="hidden lg:block" aria-label="Book">
          <div className="sticky top-24 space-y-5 rounded-3xl bg-white p-6">
            <div>
              <p className="text-lg font-semibold">Book an appointment</p>
              <p className="mt-1 text-sm text-[#6B6B6B]">Choose your services, then a time. No account needed.</p>
            </div>
            <a href={bookHref} className="flex h-12 items-center justify-center rounded-2xl text-[15px] font-semibold text-white transition hover:opacity-90" style={{ background: accent }}>
              Book an appointment
            </a>
            <ul className="divide-y divide-[#EFEFF0] text-sm">
              <li className="flex items-start gap-3 py-3"><Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" /><span className="font-medium">{status.text}</span></li>
              {settings.address && (
                <li className="flex items-start gap-3 py-3">
                  <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />
                  <span className="flex-1 font-medium">{settings.address}</span>
                  <a href="#location" className="font-semibold" style={{ color: accent }}>Directions</a>
                </li>
              )}
              {settings.phone && (
                <li>
                  <a href={`tel:${settings.phone}`} className="flex items-start gap-3 py-3">
                    <Phone className="mt-0.5 h-5 w-5 shrink-0 text-[#6B6B6B]" />
                    <span><span className="block font-medium">Call the salon</span><span className="text-[#6B6B6B]">{settings.phone}</span></span>
                  </a>
                </li>
              )}
            </ul>
          </div>
        </aside>
      </div>

      {/* Footer */}
      <footer className="border-t border-black/5">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 pb-28 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:pb-8">
          <div className="flex gap-3">
            {socials.map(({ href, label, Icon }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-[#F7F7F8]">
                <Icon className="h-5 w-5" />
              </a>
            ))}
          </div>
          <a href="https://glowdeskapp.online" className="text-sm text-[#6B6B6B] hover:text-[#1A1A1A]">
            Powered by <span className="font-semibold text-[#1A1A1A]">GlowDesk</span>
          </a>
        </div>
      </footer>

      {/* Book bar on phones and tablets */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{salonName}</p>
            <p className="truncate text-xs text-[#6B6B6B]">{status.text}</p>
          </div>
          <a href={bookHref} className="flex h-12 shrink-0 items-center rounded-2xl px-6 text-[15px] font-semibold text-white" style={{ background: accent }}>
            Book now
          </a>
        </div>
      </div>
    </div>
  )
}
