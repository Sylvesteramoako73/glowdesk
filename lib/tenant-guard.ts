import { adminDb } from '@/lib/firebase-admin'
import { getSessionUser } from '@/lib/auth'

// Plain server module (no 'use server'), so nothing here can be called from the browser.
// Every action that takes a record id must prove the record belongs to the caller's salon.

export async function requireTenantUser() {
  const user = await getSessionUser()
  if (!user?.tenantId) throw new Error('Not signed in')
  return user as typeof user & { tenantId: string }
}

export async function requireOwner() {
  const user = await requireTenantUser()
  if (user.role !== 'owner') throw new Error('Only the salon owner can do this')
  return user
}

/** Throws unless collection/id exists and belongs to the caller's salon. */
export async function assertOwned(collection: string, id: string) {
  const user = await requireTenantUser()
  if (!id || typeof id !== 'string') throw new Error('Not found')
  const doc = await adminDb.collection(collection).doc(id).get()
  if (!doc.exists || doc.data()?.tenantId !== user.tenantId) throw new Error('Not found')
  return { user, doc }
}

/** Same check, returns false instead of throwing (for read functions that return null). */
export async function isOwned(collection: string, id: string): Promise<boolean> {
  try { await assertOwned(collection, id); return true } catch { return false }
}
