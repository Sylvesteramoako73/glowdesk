import { notFound } from 'next/navigation'
import { MessageCircle, Phone, Store } from 'lucide-react'
import { getPublicSalonData } from '@/lib/actions/public-booking'
import { money, safeBrandColor, whatsappLink } from '@/lib/booking-page'
import { SubPageShell } from '../shell'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) return { title: 'Salon not found' }
  return { title: `Shop · ${data.salonName}`, description: `Products you can buy at ${data.salonName}.` }
}

export default async function ShopPage({ params }: { params: { slug: string } }) {
  const data = await getPublicSalonData(params.slug)
  if (!data) notFound()
  const { salonName, settings, products } = data
  const accent = safeBrandColor(settings.brandColor)
  const categories = [...new Set(products.map(p => p.category))]

  return (
    <SubPageShell data={data} slug={params.slug} current="Shop">
      <div className="mb-8 max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Shop</h1>
        <p className="mt-3 text-[15px] text-[#3A3A3A] sm:text-base">
          Products {salonName} sells. Send the salon a message to order, then pay and pick up on your next visit.
        </p>
      </div>

      {products.length === 0 ? (
        <div className="rounded-3xl bg-white p-10 text-center text-[15px] text-[#6B6B6B]">
          <Store className="mx-auto mb-3 h-8 w-8 text-[#AAAAAA]" />
          The salon has not listed any products yet.
        </div>
      ) : (
        <div className="space-y-10">
          {categories.map(cat => (
            <section key={cat}>
              <h2 className="mb-4 text-xl font-bold tracking-tight">{cat}</h2>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {products.filter(p => p.category === cat).map(p => {
                  const wa = whatsappLink(settings.whatsappNumber, `Hello ${salonName}, I would like to buy ${p.name} (${money(p.price)}) from your shop. Is it available?`)
                  return (
                    <li key={p.id} className="flex flex-col rounded-3xl bg-white p-5 sm:p-6">
                      <div className="flex-1">
                        {p.brand && <p className="text-xs font-medium uppercase tracking-wider text-[#8A8A8A]">{p.brand}</p>}
                        <p className="mt-1 text-base font-semibold">{p.name}</p>
                        <p className="mt-2 text-[15px]">{money(p.price)}</p>
                        <p className={`mt-1 text-sm ${p.inStock ? 'text-emerald-700' : 'text-[#8A8A8A]'}`}>{p.inStock ? 'In stock' : 'Out of stock for now'}</p>
                      </div>
                      {wa ? (
                        <a href={wa} target="_blank" rel="noopener noreferrer"
                          className="mt-5 flex h-11 items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold text-white transition hover:opacity-90"
                          style={{ background: accent }}>
                          <MessageCircle className="h-[18px] w-[18px]" /> {p.inStock ? 'Order on WhatsApp' : 'Ask when it is back'}
                        </a>
                      ) : settings.phone ? (
                        <a href={`tel:${settings.phone}`} className="mt-5 flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#EFEFF0] text-[15px] font-semibold">
                          <Phone className="h-[18px] w-[18px]" /> Call to order
                        </a>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </SubPageShell>
  )
}
