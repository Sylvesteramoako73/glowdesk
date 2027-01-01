import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { DEMO_SLUG } from '@/lib/booking-demo'
import { toMin } from '@/lib/booking-page'

export const dynamic = 'force-dynamic'

/**
 * Busy times for one day, so the booking page only offers times that are still free.
 * Returns start and end minutes per stylist, never who the client is or what they booked.
 */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const date = req.nextUrl.searchParams.get('date') ?? ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Invalid date' }, { status: 400 })
  }
  if (params.slug === DEMO_SLUG) return NextResponse.json({ busy: {} })

  try {
    const tenantSnap = await adminDb.collection('tenants').where('slug', '==', params.slug).limit(1).get()
    if (tenantSnap.empty) return NextResponse.json({ error: 'Salon not found' }, { status: 404 })
    const tenantId = tenantSnap.docs[0].id

    const snap = await adminDb.collection('appointments')
      .where('tenantId', '==', tenantId)
      .where('date', '==', date)
      .get()

    const busy: Record<string, [number, number][]> = {}
    for (const doc of snap.docs) {
      const a = doc.data()
      if (!['pending', 'confirmed'].includes(a.status)) continue
      if (!a.staffId || typeof a.startTime !== 'string') continue
      const start = toMin(a.startTime)
      const end = start + (Number(a.duration) || 0)
      ;(busy[a.staffId] ??= []).push([start, end])
    }
    return NextResponse.json({ busy }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[availability]', err)
    // If the check fails the page still works; the booking itself checks again before saving
    return NextResponse.json({ busy: {} })
  }
}
