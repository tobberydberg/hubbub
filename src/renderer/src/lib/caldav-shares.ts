import type { CalendarInfo } from './caldav'

// Calendars other people share: who shares what with you, and the shares from people on other
// Nextcloud servers that wait for you to accept them.
//
// How Nextcloud does it (35): a calendar shared with you or one of your groups or teams on the same
// server is in your calendar home at once, with its owner and what you may do (view only, or edit); there
// is nothing to accept. A calendar shared from another Nextcloud server (federated) waits as an
// invitation until you accept it (Nextcloud's own notification, or its OCS API), unless the two servers
// trust each other. Without a share you see no one's calendar: only when they're busy (free/busy).

/** A calendar someone on another server shares with you, waiting for your answer */
export interface PendingCalendarShare {
  id: number
  name: string
  color?: string
  /** Their name, and their cloud id (user@server) */
  ownerName: string
  owner: string
  /** The server the calendar is on */
  server: string
  /** You may change its events */
  writable: boolean
  /** It holds events (else only tasks) */
  events: boolean
}

// Nextcloud's share permissions
const UPDATE = 2
const CREATE = 4
const DELETE = 8

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** The pending shares in Nextcloud's answer (apps/dav federated_calendars/pending); anything odd left out */
export function parsePendingShares(data: unknown): PendingCalendarShare[] {
  if (!Array.isArray(data)) return []
  return data.flatMap((raw): PendingCalendarShare[] => {
    if (!raw || typeof raw !== 'object') return []
    const r = raw as Record<string, unknown>
    const id = typeof r.id === 'number' ? r.id : Number(r.id)
    if (!Number.isInteger(id) || id < 0) return []
    const str = (v: unknown): string => (typeof v === 'string' ? v : '')
    const owner = str(r.sharedBy)
    const permissions = Number(r.permissions) || 0
    const components = str(r.components).toUpperCase()
    const color = /^#[0-9a-f]{6}/i.exec(str(r.color))?.[0]
    return [
      {
        id,
        name: str(r.displayName) || owner,
        ...(color ? { color } : {}),
        ownerName: str(r.sharedByDisplayName) || owner,
        owner,
        server: hostOf(str(r.remoteUrl)) || owner.split('@').pop() || '',
        writable: (permissions & (UPDATE | CREATE | DELETE)) !== 0,
        events: !components || components.includes('VEVENT')
      }
    ]
  })
}

/** The calendars a person (by user id) shares with you */
export function calendarsSharedBy(calendars: CalendarInfo[], userId: string): CalendarInfo[] {
  const id = userId.toLowerCase()
  return calendars.filter((c) => c.sharedBy && c.sharedById?.toLowerCase() === id)
}

/** The link to subscribe to a published calendar with (its .ics), from any calendar app */
export const subscriptionLinkOf = (calendar: CalendarInfo): string | undefined =>
  calendar.publicUrl ? `${calendar.publicUrl.replace(/\/+$/, '')}?export` : undefined

/** Nextcloud Calendar's page for a published calendar, to look at in a browser */
export function publicPageOf(calendar: CalendarInfo, serverUrl: string): string | undefined {
  const token = calendar.publicUrl?.replace(/\/+$/, '').split('/').pop()
  if (!token) return undefined
  return `${serverUrl.replace(/\/+$/, '')}/index.php/apps/calendar/p/${token}`
}
