// Shared helpers for the public salon booking page and its booking flow.
// Pure functions only, so both the server page and the browser can use them.
import type { DayHours, WorkingHours } from '@/lib/types'
import { DEFAULT_WORKING_HOURS } from '@/lib/types'

export const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
export type DayKey = (typeof DAY_KEYS)[number]

export const DEFAULT_BRAND_COLOR = '#4A3728'

/** Colours an owner can pick for their booking page buttons and highlights. */
export const BRAND_COLORS: { name: string; hex: string }[] = [
  { name: 'Espresso', hex: '#4A3728' },
  { name: 'Black',    hex: '#1A1A1A' },
  { name: 'Rose',     hex: '#9D3B5A' },
  { name: 'Plum',     hex: '#5B2A6E' },
  { name: 'Emerald',  hex: '#1F5E4B' },
  { name: 'Navy',     hex: '#1E3A5F' },
  { name: 'Teal',     hex: '#0F766E' },
  { name: 'Gold',     hex: '#8A6A1F' },
]

/** Things a salon can say it offers, shown under Location. */
export const BOOKING_AMENITIES: { key: string; label: string }[] = [
  { key: 'wifi',       label: 'Free WiFi' },
  { key: 'parking',    label: 'Parking' },
  { key: 'aircon',     label: 'Air conditioning' },
  { key: 'card',       label: 'Card payments' },
  { key: 'momo',       label: 'Mobile money' },
  { key: 'cash',       label: 'Cash' },
  { key: 'drinks',     label: 'Complimentary drinks' },
  { key: 'wheelchair', label: 'Wheelchair access' },
  { key: 'kids',       label: 'Kids welcome' },
  { key: 'home',       label: 'Home service' },
]

export function safeBrandColor(hex?: string | null) {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : DEFAULT_BRAND_COLOR
}

/** The brand colour mixed with white, for selected rows and soft highlights. */
export function softTint(hex: string, amount = 0.16) {
  const n = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c * amount + 255 * (1 - amount))
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255)
  return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`
}

export function money(n: number) {
  return 'GHS ' + n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function durationLabel(min: number) {
  const h = Math.floor(min / 60), m = min % 60
  if (h && m) return `${h} hr ${m} min`
  if (h) return `${h} hr`
  return `${m} min`
}

export function fmt12(t: string) {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export function toMin(t: string) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function toHHMM(min: number) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

/** Today's date and the time now in Ghana, whatever the server or phone clock zone is. */
export function accraNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Accra', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(now).map(p => [p.type, p.value])
  )
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const minutes = (Number(parts.hour) % 24) * 60 + Number(parts.minute)
  return { date, minutes }
}

export function dayKeyOf(isoDate: string): DayKey {
  const [y, m, d] = isoDate.split('-').map(Number)
  return DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

export function addDays(isoDate: string, n: number) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

export function hoursFor(hours: WorkingHours | undefined, day: DayKey): DayHours {
  return (hours ?? DEFAULT_WORKING_HOURS)[day] ?? DEFAULT_WORKING_HOURS[day]
}

export function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** The short line under the salon name, such as "Open now, closes at 7:00 PM". */
export function openStatus(hours: WorkingHours | undefined, now = new Date()) {
  const { date, minutes } = accraNow(now)
  const today = hoursFor(hours, dayKeyOf(date))
  if (!today.closed) {
    const o = toMin(today.open), c = toMin(today.close)
    if (minutes >= o && minutes < c) return { open: true, text: `Open now, closes at ${fmt12(today.close)}` }
    if (minutes < o) return { open: false, text: `Opens at ${fmt12(today.open)}` }
  }
  for (let i = 1; i <= 7; i++) {
    const d = addDays(date, i)
    const h = hoursFor(hours, dayKeyOf(d))
    if (!h.closed) {
      const when = i === 1 ? 'tomorrow' : capitalise(dayKeyOf(d))
      return { open: false, text: `Closed now, opens ${when} at ${fmt12(h.open)}` }
    }
  }
  return { open: false, text: 'Closed' }
}

/** Start times for a visit of this length on this day, every 15 minutes, finishing by closing time. */
export function slotsFor(hours: WorkingHours | undefined, isoDate: string, duration: number, step = 15) {
  const h = hoursFor(hours, dayKeyOf(isoDate))
  if (h.closed) return []
  const open = toMin(h.open), close = toMin(h.close)
  const len = Math.max(duration, step)
  const out: string[] = []
  for (let t = open; t + len <= close; t += step) out.push(toHHMM(t))
  return out
}

export function dateLabel(isoDate: string) {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  })
}

export function digits(phone?: string | null) {
  return (phone ?? '').replace(/\D/g, '')
}

/** wa.me wants the number with its country code and no plus sign. */
export function whatsappLink(num?: string | null, text?: string) {
  let n = digits(num)
  if (!n) return ''
  if (n.startsWith('0')) n = '233' + n.slice(1)
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

export function mapsSearchLink(address: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
}

export function mapsDirectionsLink(address: string) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`
}

/** Only web links (and site paths) go into a page; anything else is dropped. */
export function safeUrl(u?: string | null) {
  const t = (u ?? '').trim()
  if (/^https?:\/\//i.test(t) || /^\/[^/]/.test(t)) return t
  return ''
}
