import type { AccountInfo } from '@shared/ipc'
import type { TalkCapabilities } from '@shared/talk-types'
import type { AccountView } from '@renderer/store/app'
import { isOn, type FeatureId } from './features'
import type { ModeId } from './rail'

// A server shows the parts of Hubbub it has. Talk is one of them: a Nextcloud without it still has its
// files, calendars, contacts, mail and the rest, and Hubbub shows those. The chat, calls and threads
// don't show for it, and nothing asks it for them. Its first button in the left bar then opens its
// Today (or Activity, or Follow up), and it opens on the first of its parts.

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

/** The views that are Talk's: a conversation, Threads and the list of calls */
export const TALK_VIEWS: readonly AccountView[] = ['room', 'threads', 'calls']

/** Whether a part needs Talk */
export const needsTalk = (id: FeatureId): boolean => TALK_FEATURES.includes(id)

/** The lists in the chat's place that don't need Talk, in the order its sidebar shows them */
export const HOME_LISTS = ['today', 'activity', 'followup'] as const
export type HomeList = (typeof HOME_LISTS)[number]

/** Without Talk, what the first button of the left bar (the chat's, with Talk) opens: none when all are off */
export function homeList(features: Features): HomeList | null {
  return HOME_LISTS.find((id) => isOn(features, id)) ?? null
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
    if (m === 'chat') {
      const home = homeList(opts.features)
      if (home) return home
      continue
    }
    const view = MODE_VIEW[m as ModeId]
    if (view && opts.shows(m as ModeId)) return view
  }
  return null
}

/** Whether a server without Talk can't show this view, and should open its first part instead */
export const viewNeedsTalk = (view: AccountView): boolean => TALK_VIEWS.includes(view)
