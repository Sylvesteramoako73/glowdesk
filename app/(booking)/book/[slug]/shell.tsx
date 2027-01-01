import { safeBrandColor, safeUrl, softTint } from '@/lib/booking-page'
import type { PublicSalonData } from '@/lib/actions/public-booking'
import { SalonHeader } from './home-client'

/** Header, colours and footer shared by the salon's Gift cards and Shop pages. */
export function SubPageShell({ data, slug, current, children }: {
  data: PublicSalonData; slug: string; current: 'Gift cards' | 'Shop'; children: React.ReactNode
}) {
  const { salonName, settings } = data
  const accent = safeBrandColor(settings.brandColor)
  const base = `/book/${slug}`
  const links = [
    ...(settings.giftCardsEnabled !== false ? [{ href: `${base}/gift`, label: 'Gift cards' }] : []),
    ...(settings.shopEnabled !== false ? [{ href: `${base}/shop`, label: 'Shop' }] : []),
  ]
  const sections = [
    { id: 'services', label: 'Services' },
    { id: 'gallery', label: 'Gallery' },
    { id: 'about', label: 'About' },
    { id: 'location', label: 'Location' },
  ]
  return (
    <div className="min-h-screen bg-[#EFEFF0] text-[#1A1A1A] antialiased" style={{ ['--bp-accent' as any]: accent, ['--bp-soft' as any]: softTint(accent) }}>
      <SalonHeader salonName={salonName} logoUrl={safeUrl(settings.logoUrl) || undefined} sections={sections}
        links={links} base={base} current={current} bookHref={`${base}/appointment`} />
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 sm:pt-12">{children}</div>
      <footer className="border-t border-black/5">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-8 sm:px-6">
          <a href={base} className="text-sm font-semibold">{salonName}</a>
          <a href="https://glowdeskapp.online" className="text-sm text-[#6B6B6B] hover:text-[#1A1A1A]">
            Powered by <span className="font-semibold text-[#1A1A1A]">GlowDesk</span>
          </a>
        </div>
      </footer>
    </div>
  )
}
