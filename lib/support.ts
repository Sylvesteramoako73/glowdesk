// GlowDesk support contact. Change NEXT_PUBLIC_SUPPORT_PHONE in Vercel to use another number.
export const SUPPORT_PHONE = (process.env.NEXT_PUBLIC_SUPPORT_PHONE || '+233557001326').replace(/[^\d+]/g, '')
export const SUPPORT_PHONE_LABEL = SUPPORT_PHONE.startsWith('+233') ? `0${SUPPORT_PHONE.slice(4)}` : SUPPORT_PHONE

export const supportCallHref = () => `tel:${SUPPORT_PHONE}`
export const supportWhatsAppHref = (text?: string) =>
  `https://wa.me/${SUPPORT_PHONE.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`
