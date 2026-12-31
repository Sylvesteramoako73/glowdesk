import { NextRequest, NextResponse } from 'next/server'
import { verifyAdminSession } from '@/lib/admin-auth'
import { getNoticeConfig, saveNoticeConfig, sendNoticeTest } from '@/lib/services/platform-messages'
import { NOTICE_KINDS, type NoticeKind } from '@/lib/platform-notice-defaults'

export const dynamic = 'force-dynamic'

export async function GET() {
  if (!await verifyAdminSession()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ notices: await getNoticeConfig() })
}

/** { kind, enabled?, text? } saves a switch or the wording. text: null puts the default wording back. */
export async function PUT(req: NextRequest) {
  if (!await verifyAdminSession()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const b = await req.json().catch(() => ({}))
  if (!NOTICE_KINDS.includes(b.kind)) return NextResponse.json({ error: 'Unknown text' }, { status: 400 })
  await saveNoticeConfig(b.kind as NoticeKind, { enabled: b.enabled, text: b.text })
  return NextResponse.json({ ok: true, notices: await getNoticeConfig() })
}

/** { kind } sends that text, with sample details, to GlowDesk's own number only. */
export async function POST(req: NextRequest) {
  if (!await verifyAdminSession()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!process.env.MNOTIFY_API_KEY) return NextResponse.json({ error: 'Texting is not switched on' }, { status: 503 })
  const b = await req.json().catch(() => ({}))
  if (!NOTICE_KINDS.includes(b.kind)) return NextResponse.json({ error: 'Unknown text' }, { status: 400 })
  const r = await sendNoticeTest(b.kind as NoticeKind)
  return NextResponse.json({ ok: r.success, error: r.error ?? null }, { status: r.success ? 200 : 502 })
}
