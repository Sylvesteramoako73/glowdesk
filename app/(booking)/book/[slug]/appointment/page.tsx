import { notFound } from 'next/navigation'
import { getPublicSalonData } from '@/lib/actions/public-booking'
import { paystackFeePercentServer } from '@/lib/deposit-config'
import { safeBrandColor, softTint, whatsappLink, safeUrl } from '@/lib/booking-page'
import { DEFAULT_WORKING_HOURS } from '@/lib/types'
import { DEMO_TENANT_ID } from '@/lib/booking-demo'
import { BookingFlow } from './flow'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) return { title: 'Salon not found' }
  return { title: `Book · ${data.salonName}`, robots: { index: false } }
}

export default async function AppointmentPage({ params, searchParams }: {
  params: { slug: string }; searchParams: { services?: string }
}) {
  const data = await getPublicSalonData(params.slug)
  if (!data) notFound()

  const { tenantId, salonName, settings, services, staff, locations, packages, depositsEnabled } = data
  const accent = safeBrandColor(settings.brandColor)
  const wanted = (searchParams.services ?? '').split(',').filter(Boolean)
  const initialServices = services.filter(s => wanted.includes(s.id)).map(s => s.id)

  return (
    <div className="min-h-screen bg-[#EFEFF0] text-[#1A1A1A] antialiased" style={{ ['--bp-accent' as any]: accent, ['--bp-soft' as any]: softTint(accent) }}>
      <BookingFlow
        slug={params.slug}
        tenantId={tenantId}
        isDemo={tenantId === DEMO_TENANT_ID}
        salonName={salonName}
        logoUrl={safeUrl(settings.logoUrl) || undefined}
        phone={settings.phone}
        whatsapp={whatsappLink(settings.whatsappNumber)}
        address={settings.address}
        services={services}
        staff={staff}
        locations={locations}
        packages={packages}
        workingHours={settings.workingHours ?? DEFAULT_WORKING_HOURS}
        depositPct={depositsEnabled ? (settings.depositPct ?? 0) : 0}
        feePct={paystackFeePercentServer()}
        initialServices={initialServices}
      />
    </div>
  )
}
