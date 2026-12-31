import { LifeBuoy } from 'lucide-react'
import { getSessionUser } from '@/lib/auth'
import { adminDb } from '@/lib/firebase-admin'
import { SupportButtons } from '@/components/support/support-buttons'

export const dynamic = 'force-dynamic'

export default async function SupportPage() {
  const user = await getSessionUser()
  let salon = ''
  if (user?.tenantId) {
    const s = await adminDb.collection('settings').doc(user.tenantId).get().catch(() => null)
    salon = String(s?.data()?.salonName ?? '')
  }
  const message = `Hi GlowDesk, I need help.${salon ? ` Salon: ${salon}.` : ''}${user?.name ? ` My name is ${user.name}.` : ''}`

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <span className="h-11 w-11 rounded-xl bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center">
          <LifeBuoy className="h-5 w-5 text-teal-600" />
        </span>
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Contact support</h1>
          <p className="text-sm text-gray-500">Stuck or something not working? Talk to the GlowDesk team.</p>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <SupportButtons message={message} />
        <p className="text-xs text-gray-500">
          When you message us, tell us what you were doing and what went wrong. A screenshot helps us fix it faster.
        </p>
      </div>
    </div>
  )
}
