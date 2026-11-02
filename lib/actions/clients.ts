'use server'
import { revalidatePath } from 'next/cache'
import { adminDb, docData } from '@/lib/firebase-admin'
import { ClientSchema } from '@/lib/validation'
import { getTenantId, requireTenant, getOwnedDoc, assertOwned } from '@/lib/auth'
import type { Client } from '@/lib/types'

export async function getClients(): Promise<Client[]> {
  const tenantId = await getTenantId()
  if (!tenantId) return []
  const snap = await adminDb.collection('clients')
    .where('tenantId', '==', tenantId)
    .get()
  return snap.docs.map(d => docData(d) as Client).filter(c => c.isActive).sort((a, b) => a.name.localeCompare(b.name))
}

export async function getClient(id: string): Promise<Client | null> {
  const tenantId = await getTenantId()
  if (!tenantId) return null
  try {
    const { snap } = await getOwnedDoc('clients', id, tenantId)
    return docData(snap) as Client
  } catch {
    return null
  }
}

export async function getClientWithHistory(id: string) {
  const client = await getClient(id)
  if (!client) return null
  const apptSnap = await adminDb.collection('appointments')
    .where('tenantId', '==', await getTenantId())
    .get()
  const appointments = apptSnap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter((a: any) => a.clientId === id)
    .sort((a: any, b: any) => b.date.localeCompare(a.date))
  return { ...client, appointments }
}

export async function createClient(data: {
  name: string; phone: string; email?: string; notes?: string; tags?: string; dateOfBirth?: string
}): Promise<Client> {
  const { tenantId } = await requireTenant()
  const parsed = ClientSchema.parse(data)
  const ref = adminDb.collection('clients').doc()
  const now = new Date().toISOString()
  const { dateOfBirth, ...rest } = parsed
  const doc = {
    ...rest,
    tenantId,
    email: data.email ?? null,
    notes: data.notes ?? null,
    tags: data.tags ?? '',
    dateOfBirth: dateOfBirth || null,
    loyaltyPoints: 0,
    loyaltyTier: 'Bronze',
    totalVisits: 0,
    totalSpent: 0,
    isActive: true,
    lastVisitAt: null,
    address: null,
    preferredStaff: null,
    createdAt: now,
    updatedAt: now,
  }
  await ref.set(doc)
  revalidatePath('/clients')
  return { id: ref.id, ...doc } as Client
}

export async function updateClient(id: string, data: {
  name?: string; phone?: string; email?: string; notes?: string; tags?: string; loyaltyTier?: string
}): Promise<Client> {
  const { tenantId } = await requireTenant()
  const { ref } = await getOwnedDoc('clients', id, tenantId)
  const parsed = ClientSchema.partial().parse(data)
  await ref.update({ ...parsed, updatedAt: new Date().toISOString() })
  revalidatePath('/clients')
  return docData(await ref.get()) as Client
}

export async function deleteClient(id: string) {
  const { tenantId } = await requireTenant()
  const { ref } = await getOwnedDoc('clients', id, tenantId)
  await ref.update({ isActive: false, updatedAt: new Date().toISOString() })
  revalidatePath('/clients')
}

export async function addLoyaltyPoints(clientId: string, points: number) {
  await adjustLoyaltyPoints(clientId, points, 'appointment')
}

export async function adjustLoyaltyPoints(
  clientId: string,
  delta: number,
  reason: 'appointment' | 'manual_add' | 'redemption' | 'bonus',
  note?: string
) {
  const { tenantId } = await requireTenant()
  const { ref: docRef, snap: doc } = await getOwnedDoc('clients', clientId, tenantId)
  const data     = doc.data()
  if (!data) return

  const prev      = data.loyaltyPoints ?? 0
  const newPoints = Math.max(0, prev + delta)
  const newTier   = calculateTier(newPoints, data.totalSpent ?? 0)
  const now       = new Date().toISOString()

  await Promise.all([
    docRef.update({ loyaltyPoints: newPoints, loyaltyTier: newTier, updatedAt: now }),
    docRef.collection('loyaltyLog').add({
      tenantId,
      delta,
      balanceAfter: newPoints,
      reason,
      note: note ?? null,
      createdAt: now,
    }),
  ])

  if (newTier !== data.loyaltyTier) {
    const { runAutomationForEvent } = await import('@/lib/services/automation-engine')
    await runAutomationForEvent('loyalty_upgrade', { clientId, newTier })
  }

  revalidatePath(`/clients/${clientId}`)
}

export async function getLoyaltyLog(clientId: string) {
  await assertOwned('clients', clientId)
  const snap = await adminDb
    .collection('clients').doc(clientId)
    .collection('loyaltyLog')
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get()
  return snap.docs.map(d => ({ id: d.id, ...d.data() })) as Array<{
    id: string; delta: number; balanceAfter: number; reason: string; note: string | null; createdAt: string
  }>
}

function calculateTier(points: number, spent: number): string {
  if (points >= 500 || spent >= 5000) return 'Platinum'
  if (points >= 250 || spent >= 2500) return 'Gold'
  if (points >= 100 || spent >= 1000) return 'Silver'
  return 'Bronze'
}
