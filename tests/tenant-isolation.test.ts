import { beforeEach, describe, expect, it, vi } from 'vitest'

// Runs the real server actions and the real checks in lib/auth.ts.
// Only the outside world is faked: Firestore, the session cookie and the Next.js cache.
const db = vi.hoisted(() => ({ clients: new Map<string, Record<string, unknown>>() }))
const session = vi.hoisted(() => ({ current: 'owner-a' }))

vi.mock('react', async importOriginal => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: <T,>(fn: T) => fn,
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () => ({ get: () => ({ value: session.current }) }),
}))
vi.mock('@/lib/firebase-admin', () => {
  const docRef = (id: string) => {
    const ref = {
      id,
      get: async () => ({ id, exists: db.clients.has(id), data: () => db.clients.get(id) }),
      update: async (patch: Record<string, unknown>) => {
        db.clients.set(id, { ...db.clients.get(id), ...patch })
      },
    }
    return ref
  }
  return {
    adminDb: { collection: () => ({ doc: docRef }) },
    adminAuth: {
      verifySessionCookie: async (uid: string) => ({
        uid,
        email: `${uid}@example.com`,
        role: 'owner',
        tenantId: uid === 'owner-a' ? 'tenant-a' : 'tenant-b',
      }),
    },
    docData: (snap: { id: string; data: () => Record<string, unknown> | undefined }) => ({ id: snap.id, ...snap.data() }),
  }
})

import { deleteClient, getClient, updateClient } from '@/lib/actions/clients'

describe('a user from one tenant and another tenant\'s client', () => {
  beforeEach(() => {
    session.current = 'owner-a'
    db.clients.clear()
    db.clients.set('client-of-b', { tenantId: 'tenant-b', name: 'Client of B', phone: '0240000000', isActive: true })
  })

  it('cannot read it', async () => {
    expect(await getClient('client-of-b')).toBeNull()
  })

  it('cannot edit it', async () => {
    await expect(updateClient('client-of-b', { name: 'Changed by A' })).rejects.toThrow('Not found')
    expect(db.clients.get('client-of-b')?.name).toBe('Client of B')
  })

  it('cannot delete it', async () => {
    await expect(deleteClient('client-of-b')).rejects.toThrow('Not found')
    expect(db.clients.get('client-of-b')?.isActive).toBe(true)
  })

  it('still works for the tenant that owns the client', async () => {
    session.current = 'owner-b'
    expect((await getClient('client-of-b'))?.name).toBe('Client of B')
    await updateClient('client-of-b', { name: 'Changed by B' })
    expect(db.clients.get('client-of-b')?.name).toBe('Changed by B')
  })
})
