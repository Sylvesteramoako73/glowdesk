import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimit } from '@/lib/rate-limit'
import { completeGiftPurchase } from '@/lib/gift-online'

const Schema = z.object({ tenantId: z.string().min(1).max(128), reference: z.string().min(5).max(200) })

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (!rateLimit(`gift-done:${ip}`, 10, 60_000).allowed) return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })
  const parsed = Schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  const r = await completeGiftPurchase(parsed.data.reference, parsed.data.tenantId)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 402 })
  return NextResponse.json(r)
}
