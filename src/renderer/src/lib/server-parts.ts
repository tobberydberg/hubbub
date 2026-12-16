import type { AccountInfo } from '@shared/ipc'
import type { TalkCapabilities } from '@shared/talk-types'
import type { AccountView } from '@renderer/store/app'
import { isOn, type FeatureId } from './features'
import type { ModeId } from './rail'

// A server shows the parts of Hubbub it has. Talk is one of them: a Nextcloud without it still has its
// files, calendars, contacts, mail and the rest, and Hubbub shows those. The chat, calls and threads
// don't show for it, and nothing asks it for them. It opens on the first of its parts in the left bar
// (Today, unless you moved or switched it off).

type Features = Partial<Record<FeatureId, boolean>>

/**
 * Whether the server has Talk: what its capabilities said when it last connected, or before that, what
 * it had when you signed in. Servers from before this was known have it (Hubbub needed it then).
 */
export function serverHasTalk(a: { caps?: TalkCapabilities; info: AccountInfo } | undefined): boolean {
  if (!a) return false
  return a.caps ? a.caps.talk !== false : a.info.talk !== false
}

/** Whether the server has the User status app (your status, and others'), as far as known */
export const serverHasUserStatus = (a: { caps?: TalkCapabilities } | undefined): boolean =>
  a?.caps?.userStatus !== false

/** The parts besides the chat that are Talk's */
export const TALK_FEATURES: readonly FeatureId[] = ['threads', 'calls']

/** The views that are Talk's: a conversation, the chat's lists (Threads, Unread, Drafts) and the calls */
export const TALK_VIEWS: readonly AccountView[] = ['room', 'threads', 'unread', 'drafts', 'calls']

/** Whether a part needs Talk */
export const needsTalk = (id: FeatureId): boolean => TALK_FEATURES.includes(id)

/** Activity's places, in the order its sidebar shows them: the feed, Follow up, and the calls (Talk's) */
export const ACTIVITY_PLACES = ['activity', 'followup', 'calls'] as const
export type ActivityPlace = (typeof ACTIVITY_PLACES)[number]

/** Whether a view is one of Activity's places */
export const isActivityPlace = (view: string): view is ActivityPlace =>
  (ACTIVITY_PLACES as readonly string[]).includes(view)

/** Activity's places that show: those switched on, the calls only with Talk */
export function activityPlaces(features: Features, talk: boolean): ActivityPlace[] {
  return ACTIVITY_PLACES.filter((id) => isOn(features, id) && (talk || !needsTalk(id)))
}

/** Where Activity opens: where you were last while that still shows, else its first place; null with none */
export function activityPlace(features: Features, talk: boolean, last?: ActivityPlace): ActivityPlace | null {
  const places = activityPlaces(features, talk)
  return last && places.includes(last) ? last : (places[0] ?? null)
}

/** The view a button of the left bar opens, when its part shows for a server without Talk */
const MODE_VIEW: Partial<Record<ModeId, AccountView>> = {
  mail: 'mail',
  calendar: 'calendar',
  contacts: 'contacts',
  files: 'files',
  notes: 'notes',
  tasks: 'tasks',
  deck: 'deck',
  assistant: 'assistant'
}

/**
 * What a server opens on: its conversations with Talk; without, the first of its parts in the left
 * bar's order (`order`, as modeOrder gives it) that it shows (`shows`: switched on and on the server).
 * Null when it has none of them.
 */
export function firstView(opts: {
  talk: boolean
  features: Features
  order: readonly string[]
  shows: (mode: ModeId) => boolean
}): AccountView | null {
  if (opts.talk) return 'room'
  for (const m of opts.order) {
    if (m === 'today') {
      if (isOn(opts.features, 'today')) return 'today'
      continue
    }
    if (m === 'activity') {
      const place = activityPlace(opts.features, false)
      if (place) return place
      continue
    }
    const view = MODE_VIEW[m as ModeId]
    if (view && opts.shows(m as ModeId)) return view
  }
  return null
}

/** Whether a server without Talk can't show this view, and should open its first part instead */
export const viewNeedsTalk = (view: AccountView): boolean => TALK_VIEWS.includes(view)
