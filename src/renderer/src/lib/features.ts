import { t } from '@renderer/i18n'

// The parts of Hubbub besides the chat, which can each be turned off in Settings → Features. A part that
// is off doesn't show anywhere (its switch, its sidebar entry, its menu items, its links) and does no
// work in the background. The chat itself and calling are always there on a server with Talk; the list
// of calls can be off. A part a server doesn't have doesn't show for it, even when on.

export type FeatureId =
  | 'calls'
  | 'mail'
  | 'today'
  | 'threads'
  | 'activity'
  | 'followup'
  | 'calendar'
  | 'contacts'
  | 'files'
  | 'notes'
  | 'tasks'
  | 'deck'
  | 'whiteboard'
  | 'assistant'
  | 'menubar'

/** What a part needs on the server, named in settings:featureNeeds.<id> */
export type FeatureNeeds = 'talk' | 'mail' | 'notes' | 'deck' | 'whiteboard' | 'assistant'

export interface Feature {
  id: FeatureId
  /** The Nextcloud app a server needs for it; servers without it don't show it */
  needs?: FeatureNeeds
}

// In the order Settings → Features shows them. Their names and what they do are in settings.json
// (features.<id>.name and .description), asked for when shown: featureName(), featureDescription().
export const FEATURES: Feature[] = [
  { id: 'today' },
  { id: 'threads', needs: 'talk' },
  { id: 'activity' },
  { id: 'followup' },
  { id: 'mail', needs: 'mail' },
  { id: 'calls', needs: 'talk' },
  { id: 'calendar' },
  { id: 'contacts' },
  { id: 'files' },
  { id: 'notes', needs: 'notes' },
  { id: 'tasks' },
  { id: 'deck', needs: 'deck' },
  { id: 'whiteboard', needs: 'whiteboard' },
  { id: 'menubar' },
  { id: 'assistant', needs: 'assistant' }
]

/** A part's name, in the language of the window */
export const featureName = (id: FeatureId): string => t(`settings:features.${id}.name`)

/** What a part does, in the language of the window */
export const featureDescription = (id: FeatureId): string => t(`settings:features.${id}.description`)

/** What a part needs on the server ("Nextcloud Mail or a mail server"), if anything */
export const featureNeeds = (f: Feature): string | undefined =>
  f.needs && t(`settings:featureNeeds.${f.needs}`)

/** Whether a part is on: one never switched off is (the menu bar icon has its own default) */
export const isOn = (features: Partial<Record<FeatureId, boolean>>, id: FeatureId): boolean =>
  id === 'menubar' && features[id] === undefined ? MENU_BAR_DEFAULT : features[id] !== false

/** The menu bar icon starts on in macOS; on Windows and Linux, where it's the tray, when you turn it on */
const MENU_BAR_DEFAULT = typeof window !== 'undefined' && window.hubbub?.platform === 'darwin'

/** A server's answer to whether it has what a part needs, for one question (`server/part/choice`) */
export interface ServerAnswer {
  key: string
  has: boolean
}

/**
 * Whether a part shows, from the server's last answer: the answer to what's asked now, or while that is
 * still being asked, the same server's answer before. Changing Mail's account between Nextcloud Mail and
 * a mail server asks again; Mail stays in the left bar meanwhile, and goes only if the answer is no.
 */
export function shownFromAnswer(answer: ServerAnswer | null, key: string): boolean {
  if (!answer) return false
  if (answer.key === key) return answer.has
  // The same server and part: the key without its last piece (the choice asked about)
  const part = (k: string): string => k.slice(0, k.lastIndexOf('/'))
  return part(answer.key) === part(key) && answer.has
}
