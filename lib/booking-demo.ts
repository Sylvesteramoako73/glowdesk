// A sample salon for /book/glowdesk-demo, so the booking page can be seen and shown to
// prospects without touching any real salon. Bookings made here are never saved.
import type { PublicSalonData } from '@/lib/actions/public-booking'
import type { Service, Staff } from '@/lib/types'

export const DEMO_SLUG = 'glowdesk-demo'
export const DEMO_TENANT_ID = 'glowdesk-demo'

const now = '2027-01-01T00:00:00.000Z'

function svc(id: string, category: string, name: string, price: number, duration: number, description: string | null = null, isPopular = false): Service {
  return { id, name, category, description, duration, price, isActive: true, isPopular, createdAt: now, updatedAt: now }
}

function person(id: string, name: string, role: string): Staff {
  return {
    id, name, role, phone: null, email: null, specialties: '', rating: 5, commissionRate: 0,
    isActive: true, isAvailable: true, color: '#4A3728', locationId: null, locationName: null, createdAt: now, updatedAt: now,
  }
}

export function demoSalonData(): PublicSalonData {
  const services: Service[] = [
    svc('d1',  'Braids & natural hair', 'Knotless braids, medium', 350, 240, 'Shoulder length, hair included', true),
    svc('d2',  'Braids & natural hair', 'Cornrows, all back', 120, 90),
    svc('d3',  'Braids & natural hair', 'Twist out and style', 150, 75),
    svc('d4',  'Braids & natural hair', 'Wash, treat and blow dry', 100, 60),
    svc('d5',  'Hair care & styling', 'Silk press', 200, 90, 'Includes wash and deep condition', true),
    svc('d6',  'Hair care & styling', 'Frontal wig install', 300, 120),
    svc('d7',  'Hair care & styling', 'Trim and shape', 60, 30),
    svc('d8',  'Nails', 'Gel manicure', 120, 60, null, true),
    svc('d9',  'Nails', 'Acrylic full set', 250, 90),
    svc('d10', 'Nails', 'Classic pedicure', 100, 45),
    svc('d11', 'Facials & skin', 'Signature glow facial', 280, 60, 'Cleanse, exfoliate, mask and massage'),
    svc('d12', 'Facials & skin', 'Brow shaping', 50, 20),
    svc('d13', 'Lashes', 'Classic lash extensions', 220, 90),
    svc('d14', 'Massage', 'Relaxing full body massage', 300, 60),
  ]
  return {
    tenantId: DEMO_TENANT_ID,
    salonName: 'Amara Beauty Studio',
    settings: {
      salonName: 'Amara Beauty Studio',
      tagline: 'Hair, nails and skin care in the heart of Osu',
      about: 'A calm, modern studio for hair, nails and skin care. Every visit is done by trained stylists using quality products, with careful attention to comfort and hygiene. This is a sample page that shows how your salon can look on GlowDesk.',
      phone: '0557001326',
      whatsappNumber: '0557001326',
      address: 'Oxford Street, Osu, Accra',
      email: '',
      depositPct: 30,
      brandColor: '#4A3728',
      coverImageUrl: '/images/salon-interior.jpg',
      galleryImages: ['/images/salon-interior.jpg', '/images/team.jpg', '/images/salon-owner.jpg'],
      amenities: ['wifi', 'aircon', 'parking', 'momo', 'card'],
      instagramUrl: 'https://www.instagram.com/',
      workingHours: {
        monday:    { open: '09:00', close: '19:00', closed: false },
        tuesday:   { open: '09:00', close: '19:00', closed: false },
        wednesday: { open: '09:00', close: '19:00', closed: false },
        thursday:  { open: '09:00', close: '19:00', closed: false },
        friday:    { open: '09:00', close: '20:00', closed: false },
        saturday:  { open: '08:00', close: '20:00', closed: false },
        sunday:    { open: '13:00', close: '18:00', closed: false },
      },
    },
    services,
    staff: [person('s1', 'Akosua', 'Senior stylist'), person('s2', 'Efua', 'Nail technician'), person('s3', 'Yaa', 'Skin therapist')],
    locations: [],
    packages: [],
    depositSubaccount: null,
    depositsEnabled: false,
    products: [
      { id: 'p1', name: 'Shea butter hair cream', brand: 'Amara Naturals', category: 'Hair care', price: 85, inStock: true },
      { id: 'p2', name: 'Moisturising shampoo, 500 ml', brand: 'Amara Naturals', category: 'Hair care', price: 120, inStock: true },
      { id: 'p3', name: 'Edge control gel', brand: null, category: 'Hair care', price: 45, inStock: false },
      { id: 'p4', name: 'Cuticle oil', brand: null, category: 'Nails', price: 40, inStock: true },
      { id: 'p5', name: 'Vitamin C face serum', brand: 'Glow Lab', category: 'Skin care', price: 180, inStock: true },
    ],
  }
}
