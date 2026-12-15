import type { CalendarInfo } from './caldav'

// The calendars and task lists shared with you, grouped by the person who shared them: the people A–Z by
// name, and each one's calendars A–Z, in the language the app speaks. A calendar from another Nextcloud
// server is grouped by its owner and that server, so two people of the same name on two servers stay
// apart. Used by the desktop's sidebars and by the iPhone's lists.

type Shared = Pick<CalendarInfo, 'name' | 'sharedBy' | 'sharedById' | 'federated'>

export interface OwnerGroup<T> {
  /** The same for the same person on the same server: what its folding is remembered by */
  key: string
  /** Their name as Nextcloud gives it */
  name: string
  /** Shared from someone on another Nextcloud server */
  federated: boolean
  /** Their calendars (or lists), A–Z */
  items: T[]
}

const compare = (locale?: string) => (a: string, b: string) =>
  a.localeCompare(b, locale, { sensitivity: 'base', numeric: true })

/** Whose a shared calendar is: their user id, else their name; another server's apart from this one's */
export const ownerKey = (c: Shared): string =>
  c.federated ? `remote:${c.sharedById ?? ''}` : `user:${(c.sharedById || c.sharedBy || '').toLowerCase()}`

/** The calendars shared with you (those with `sharedBy`), by the person who shared them */
export function groupByOwner<T extends Shared>(calendars: readonly T[], locale?: string): OwnerGroup<T>[] {
  const by = compare(locale)
  const groups = new Map<string, OwnerGroup<T>>()
  for (const c of calendars) {
    if (!c.sharedBy) continue
    const key = ownerKey(c)
    const group = groups.get(key)
    if (group) group.items.push(c)
    else groups.set(key, { key, name: c.sharedBy, federated: !!c.federated, items: [c] })
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => by(a.name, b.name)) }))
    .sort((a, b) => by(a.name, b.name) || Number(a.federated) - Number(b.federated) || by(a.key, b.key))
}

/** Your own first, as they are, then those shared with you by person: for a list with no headings */
export function ownFirstByOwner<T extends Shared>(calendars: readonly T[], locale?: string): T[] {
  return [...calendars.filter((c) => !c.sharedBy), ...groupByOwner(calendars, locale).flatMap((g) => g.items)]
}
