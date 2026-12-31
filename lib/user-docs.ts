// Server only helpers for user records. Kept out of the 'use server' actions file
// so the browser can never call them directly.
import 'server-only'
import { adminDb } from '@/lib/firebase-admin'
import type { Role } from '@/lib/actions/users'

const col = () => adminDb.collection('users')

export async function createUserDoc(uid: string, name: string, email: string): Promise<Role> {
  // Every new signup is an owner of their own salon account
  const role: Role = 'owner'

  await col().doc(uid).set({
    name,
    email,
    role,
    createdAt: new Date().toISOString(),
  })

  return role
}

export async function getUserRole(uid: string): Promise<Role> {
  const doc = await col().doc(uid).get()
  return (doc.data()?.role as Role) ?? 'staff'
}
