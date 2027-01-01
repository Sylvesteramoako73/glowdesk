import { notFound } from 'next/navigation'
import { getPublicSalonData } from '@/lib/actions/public-booking'
import { paystackFeePercentServer } from '@/lib/deposit-config'
import { whatsappLink } from '@/lib/booking-page'
import { DEMO_TENANT_ID } from '@/lib/booking-demo'
import { SubPageShell } from '../shell'
import { GiftForm } from './gift-form'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) return { title: 'Salon not found' }
  return { title: `Gift cards · ${data.salonName}`, description: `Send someone a visit to ${data.salonName}.` }
}

export default async function GiftPage({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data || data.settings.giftCardsEnabled === false) notFound()
  const { tenantId, salonName, settings, depositSubaccount } = data

  return (
    <SubPageShell data={data} slug={params.slug} current="Gift cards">
      <GiftForm
        tenantId={tenantId}
        slug={params.slug}
        salonName={salonName}
        canPayOnline={!!depositSubaccount && tenantId !== DEMO_TENANT_ID}
        isDemo={tenantId === DEMO_TENANT_ID}
        whatsapp={whatsappLink(settings.whatsappNumber)}
        phone={settings.phone}
        feePct={paystackFeePercentServer()}
      />
    </SubPageShell>
  )
}
