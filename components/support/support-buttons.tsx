import { Phone, MessageCircle } from 'lucide-react'
import { supportCallHref, supportWhatsAppHref, SUPPORT_PHONE_LABEL } from '@/lib/support'

/** The two ways to reach GlowDesk support: a phone call or a WhatsApp chat. */
export function SupportButtons({ message }: { message?: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <a
        href={supportCallHref()}
        className="flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-4 hover:border-teal-500 transition-colors"
      >
        <span className="h-10 w-10 rounded-full bg-teal-50 dark:bg-teal-900/30 flex items-center justify-center">
          <Phone className="h-5 w-5 text-teal-600" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">Call us</span>
          <span className="block text-xs text-gray-500">{SUPPORT_PHONE_LABEL}</span>
        </span>
      </a>
      <a
        href={supportWhatsAppHref(message)} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-4 hover:border-green-500 transition-colors"
      >
        <span className="h-10 w-10 rounded-full bg-green-50 dark:bg-green-900/30 flex items-center justify-center">
          <MessageCircle className="h-5 w-5 text-green-600" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">Chat on WhatsApp</span>
          <span className="block text-xs text-gray-500">We usually reply within the day</span>
        </span>
      </a>
    </div>
  )
}
