import { RoomType, type ConversationTag, type Room } from '@shared/talk-types'
import { isGroupMessage } from './rooms'
import type { LocalCategory, SortMode } from '@renderer/store/prefs'
import { eventTime, isMeeting, isSoon, meetingEnd, OBJECT_TYPE_EVENT, sortMeetings } from './events'
import { t } from '@renderer/i18n'

export type CategoryKind = 'unread' | 'favorites' | 'custom' | 'channels' | 'meetings' | 'dms' | 'archived'

export interface SidebarCategory {
  id: string
  name: string
  kind: CategoryKind
  rooms: Room[]
  collapsed: boolean
  sortMode: SortMode
  /** Server-side conversation tag id, when the category is backed by Talk conversation tags */
  tagId?: string
}

export interface CategoryInput {
  rooms: Room[]
  tags: ConversationTag[]
  useServerTags: boolean
  localCategories: LocalCategory[]
  collapsed: Record<string, boolean>
  sortModes: Record<string, SortMode>
  showArchived: boolean
  /** Meetings that ended before this time (unix seconds) are left out unless unread or open; null shows all */
  hideMeetingsBefore: number | null
  /** The user's own "is a meeting" choices by token */
  meetingOverrides?: Record<string, boolean>
  activeToken?: string | null
  /** When each meeting conversation's event is next, by token, from the calendar (see meetingTimesFrom) */
  meetingTimes?: MeetingTimes
  /** The user's own order of the categories, by id; categories not in it keep their place after their usual neighbour */
  order?: string[]
  /** Unread conversations gathered in a group of their own at the top, out of their usual categories */
  unreadFirst?: boolean
  /** A conversation that stays in that group although read (the one open since it was unread) */
  keepUnread?: string | null
  now?: number
}

/** The times (unix seconds) of a meeting's occurrence that is running or next, by its conversation's token */
export type MeetingTimes = Record<string, { start: number; end: number }>

/**
 * From the calendar's coming events (ms), the occurrence of each meeting conversation that is running or
 * next. A recurring event's conversation carries the first occurrence's time, which would make today's
 * meeting look long over; the calendar knows when it really is.
 */
export function meetingTimesFrom(
  events: { talkToken?: string; start: number; end: number; allDay?: boolean; myAnswer?: string | null }[],
  nowMs = Date.now()
): MeetingTimes {
  const times: MeetingTimes = {}
  for (const e of events) {
    if (!e.talkToken || e.allDay || e.myAnswer === 'DECLINED' || e.end <= nowMs) continue
    const had = times[e.talkToken]
    const start = Math.floor(e.start / 1000)
    if (!had || start < had.start) times[e.talkToken] = { start, end: Math.floor(e.end / 1000) }
  }
  return times
}

/** An event's conversation with the time of the occurrence the calendar has, when that is later than its own */
function atOccurrence(r: Room, times: MeetingTimes | undefined): Room {
  const at = times?.[r.token]
  if (!at || r.objectType !== OBJECT_TYPE_EVENT) return r
  const own = eventTime(r)
  if (own && own.end >= at.end) return r
  return { ...r, objectId: `${at.start}#${at.end}` }
}

export const isDirect = (r: Room): boolean =>
  r.type === RoomType.OneToOne ||
  r.type === RoomType.OneToOneFormer ||
  r.type === RoomType.NoteToSelf ||
  isGroupMessage(r)

export function sortRooms(rooms: Room[], mode: SortMode): Room[] {
  const copy = [...rooms]
  if (mode === 'alpha') {
    copy.sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }))
  } else {
    copy.sort((a, b) => b.lastActivity - a.lastActivity)
  }
  return copy
}

/** Groups conversations into Mattermost-style sidebar categories. */
export function buildCategories(input: CategoryInput): SidebarCategory[] {
  const { rooms, tags, useServerTags, localCategories, collapsed, sortModes, showArchived } = input
  const now = input.now ?? Date.now() / 1000
  // Breakout rooms show under their conversation, not in the sidebar
  const listed = rooms.filter((r) => r.objectType !== 'room')
  const unread = input.unreadFirst
    ? listed
        .filter((r) => !r.isArchived && (r.unreadMessages > 0 || r.token === input.keepUnread))
        .sort((a, b) => b.lastActivity - a.lastActivity)
    : []
  const active = listed.filter((r) => !r.isArchived && !unread.includes(r))
  const archived = listed.filter((r) => r.isArchived)

  const favorites: Room[] = []
  const channels: Room[] = []
  const dms: Room[] = []
  const meetings: Room[] = []
  const custom = new Map<string, Room[]>()

  const customTags = useServerTags
    ? tags.filter((t) => t.type === 'custom').sort((a, b) => a.sortOrder - b.sortOrder)
    : []
  const tagIds = new Set(customTags.map((t) => t.id))
  const localByToken = new Map<string, string>()
  if (!useServerTags) {
    for (const c of localCategories) for (const t of c.tokens) localByToken.set(t, c.id)
  }

  for (const r of active) {
    if (r.isFavorite) {
      favorites.push(r)
      continue
    }
    const catId = useServerTags ? r.tagIds?.find((id) => tagIds.has(id)) : localByToken.get(r.token)
    if (catId) {
      const list = custom.get(catId) ?? []
      list.push(r)
      custom.set(catId, list)
    } else if (isMeeting(r, input.meetingOverrides)) {
      const m = atOccurrence(r, input.meetingTimes)
      // Conversations the user marked as meetings have no end time (often recurring syncs), so never hide
      // them. A call or chat after the meeting (a recurring event's conversation keeps the first
      // occurrence's time) counts as the end too.
      const hidden =
        input.meetingOverrides?.[r.token] !== true &&
        input.hideMeetingsBefore !== null &&
        Math.max(meetingEnd(m), m.lastActivity) < input.hideMeetingsBefore &&
        m.unreadMessages === 0 &&
        m.token !== input.activeToken
      if (!hidden) meetings.push(m)
    } else if (isDirect(r)) {
      dms.push(r)
    } else {
      channels.push(r)
    }
  }

  const mode = (id: string, fallback: SortMode): SortMode => sortModes[id] ?? fallback
  const result: SidebarCategory[] = []

  if (favorites.length) {
    result.push({
      id: 'favorites',
      name: t('sidebar.categories.favorites'),
      kind: 'favorites',
      rooms: sortRooms(favorites, mode('favorites', 'alpha')),
      collapsed: !!collapsed.favorites,
      sortMode: mode('favorites', 'alpha')
    })
  }

  if (useServerTags) {
    for (const t of customTags) {
      result.push({
        id: `tag:${t.id}`,
        name: t.name,
        kind: 'custom',
        tagId: t.id,
        rooms: sortRooms(custom.get(t.id) ?? [], mode(`tag:${t.id}`, 'alpha')),
        collapsed: t.collapsed,
        sortMode: mode(`tag:${t.id}`, 'alpha')
      })
    }
  } else {
    for (const c of localCategories) {
      result.push({
        id: c.id,
        name: c.name,
        kind: 'custom',
        rooms: sortRooms(custom.get(c.id) ?? [], mode(c.id, 'alpha')),
        collapsed: !!collapsed[c.id],
        sortMode: mode(c.id, 'alpha')
      })
    }
  }

  result.push({
    id: 'channels',
    name: t('sidebar.categories.channels'),
    kind: 'channels',
    rooms: sortRooms(channels, mode('channels', 'alpha')),
    collapsed: !!collapsed.channels,
    sortMode: mode('channels', 'alpha')
  })
  if (meetings.length) {
    result.push({
      id: 'meetings',
      name: t('sidebar.categories.meetings'),
      kind: 'meetings',
      rooms: sortMeetings(meetings, now),
      collapsed: !!collapsed.meetings,
      sortMode: 'recent'
    })
  }
  result.push({
    id: 'dms',
    name: t('sidebar.categories.dms'),
    kind: 'dms',
    rooms: sortRooms(dms, mode('dms', 'recent')),
    collapsed: !!collapsed.dms,
    sortMode: mode('dms', 'recent')
  })

  if (showArchived && archived.length) {
    result.push({
      id: 'archived',
      name: t('sidebar.categories.archived'),
      kind: 'archived',
      rooms: sortRooms(archived, 'recent'),
      collapsed: collapsed.archived ?? true,
      sortMode: 'recent'
    })
  }
  const ordered = input.order?.length ? orderCategories(result, input.order) : result
  // Unread stays at the top, wherever the others were moved
  if (!unread.length) return ordered
  return [
    {
      id: 'unread',
      name: t('sidebar.categories.unread'),
      kind: 'unread',
      rooms: unread,
      collapsed: !!collapsed.unread,
      sortMode: 'recent'
    },
    ...ordered
  ]
}

/**
 * Puts categories in the user's order. One the order doesn't know (a new custom category, Meetings when it
 * first has a meeting) goes right after the category it follows by default.
 */
export function orderCategories(cats: SidebarCategory[], order: string[]): SidebarCategory[] {
  const byId = new Map(cats.map((c) => [c.id, c]))
  const ids = order.filter((id, i) => byId.has(id) && order.indexOf(id) === i)
  cats.forEach((c, i) => {
    if (ids.includes(c.id)) return
    const before = i > 0 ? ids.indexOf(cats[i - 1].id) : -1
    ids.splice(before + 1, 0, c.id)
  })
  return ids.map((id) => byId.get(id)!)
}

/** The order after moving a category to `index` among the shown ones */
export function moveCategory(cats: SidebarCategory[], id: string, index: number): string[] {
  const ids = cats.map((c) => c.id).filter((x) => x !== id)
  ids.splice(Math.max(0, Math.min(index, ids.length)), 0, id)
  return ids
}

/** Meetings that ended or had a call or message this recently still show in a collapsed Meetings */
const JUST_OVER = 24 * 3600

/**
 * Rooms shown for a category: collapsed categories still show unread and active rooms, like Mattermost,
 * and collapsed Meetings also show meetings that are running, about to start or just over.
 */
export function visibleRooms(
  cat: SidebarCategory,
  activeToken: string | null,
  now = Date.now() / 1000
): Room[] {
  if (!cat.collapsed) return cat.rooms
  // Folded, Unread keeps only the one open
  if (cat.kind === 'unread') return cat.rooms.filter((r) => r.token === activeToken)
  return cat.rooms.filter(
    (r) =>
      r.token === activeToken ||
      r.unreadMessages > 0 ||
      r.unreadMention ||
      (cat.kind === 'meetings' &&
        (isSoon(r, now) ||
          (meetingEnd(r) <= now && Math.max(meetingEnd(r), r.lastActivity) > now - JUST_OVER)))
  )
}
