'use server'
import { adminDb, docData } from '@/lib/firebase-admin'
import type { Service, Staff, SalonSettings } from '@/lib/types'
import type { Location } from '@/lib/actions/locations'
import type { ServicePackage } from '@/lib/actions/packages'
import { DEMO_SLUG, demoSalonData } from '@/lib/booking-demo'

export type PublicSalonData = {
  tenantId: string
  salonName: string
  settings: SalonSettings
  services: Service[]
  staff: Staff[]
  locations: Location[]
  packages: ServicePackage[]
  depositSubaccount: string | null   // salon's Paystack subaccount; deposits split straight to it
  depositsEnabled: boolean           // false when the salon has nowhere to receive deposits yet
  products: PublicProduct[]          // what the salon sells, for the Shop page
}

/** Only what a client needs to see: never cost price or stock counts. */
export type PublicProduct = {
  id: string
  name: string
  brand: string | null
  category: string
  price: number
  inStock: boolean
}

export async function getPublicSalonData(slug: string): Promise<PublicSalonData | null> {
  // The sample page works even where the database is not set up (for example a preview build)
  if (slug === DEMO_SLUG) {
    const real = await Promise.race([
      adminDb.collection('tenants').where('slug', '==', slug).limit(1).get().catch(() => null),
      new Promise<null>(r => setTimeout(() => r(null), 3000)),
    ])
    if (!real || real.empty) return demoSalonData()
  }
  const tenantSnap = await adminDb.collection('tenants')
    .where('slug', '==', slug).limit(1).get()
  if (tenantSnap.empty) return null

  const tenantDoc  = tenantSnap.docs[0]
  const tenantId   = tenantDoc.id
  const tenantData = tenantDoc.data()

  const [servicesSnap, staffSnap, settingsDoc, locationsSnap, packagesSnap, inventorySnap] = await Promise.all([
    adminDb.collection('services').where('tenantId', '==', tenantId).get(),
    adminDb.collection('staff').where('tenantId', '==', tenantId).where('isActive', '==', true).get(),
    adminDb.collection('settings').doc(tenantId).get(),
    adminDb.collection('locations').where('tenantId', '==', tenantId).get(),
    adminDb.collection('packages').where('tenantId', '==', tenantId).where('isActive', '==', true).get(),
    adminDb.collection('inventory').where('tenantId', '==', tenantId).get().catch(() => null),
  ])

  const services = servicesSnap.docs
    .map(d => docData(d) as Service)
    .filter(s => s.isActive)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))

  const staff = staffSnap.docs
    .map(d => docData(d) as Staff)
    .sort((a, b) => a.name.localeCompare(b.name))

  const rawSettings = (settingsDoc.data() ?? {}) as SalonSettings
  const depositSubaccount = rawSettings.paystackSubaccountCode ?? null
  const depositsEnabled   = !!depositSubaccount || !!rawSettings.paystackRecipientCode
  // Public page: never send payout details, emails or internal codes to the browser
  const settings = Object.fromEntries(
    Object.entries(rawSettings).filter(([k]) => !/^(paystack|payout|settlement)/.test(k))
  ) as SalonSettings
  const salonName = settings.salonName || tenantData.name || 'Salon'

  const locations = locationsSnap.docs
    .map(d => ({ id: d.id, ...d.data() } as Location))
    .filter(l => l.isActive)
    .sort((a, b) => a.name.localeCompare(b.name))

  const packages = packagesSnap.docs
    .map(d => docData(d) as ServicePackage)
    .sort((a, b) => a.name.localeCompare(b.name))

  const products: PublicProduct[] = rawSettings.shopEnabled === false || !inventorySnap ? [] : inventorySnap.docs
    .map(d => ({ id: d.id, p: d.data() }))
    .filter(({ p }) => p.isActive !== false && Number(p.sellingPrice) > 0 && p.name)
    .map(({ id, p }) => ({
      id, name: String(p.name), brand: p.brand ? String(p.brand) : null, category: String(p.category || 'Products'),
      price: Number(p.sellingPrice), inStock: Number(p.stockLevel) > 0,
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))

  return { tenantId, salonName, settings, services, staff, locations, packages, depositSubaccount, depositsEnabled, products }
}
