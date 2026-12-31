import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth'
import { smsStatus } from '@/lib/sms-credits'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getSessionUser()
  if (!user?.tenantId || user.role === 'staff') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ ...(await smsStatus(user.tenantId)), tenantId: user.tenantId, email: user.email, isOwner: user.role === 'owner' })
}
