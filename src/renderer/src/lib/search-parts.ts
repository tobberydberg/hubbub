import type { UnifiedSearchEntry } from '@shared/talk-types'
import { isOn, type FeatureId } from './features'
import { t } from '@renderer/i18n'

// The search at the top of the window looks through Hubbub's parts: conversations and messages (Talk's
// search), mail (Nextcloud Mail's search, or the mail server's), and files, events, contacts, notes and
// tasks (Nextcloud's unified search). Settings → Search says which parts it covers; a part switched off
// there is left out.

export type SearchPart = 'messages' | 'mail' | 'files' | 'calendar' | 'contacts' | 'notes' | 'tasks'

export interface SearchPartInfo {
  id: SearchPart
  /** Its name in the window's language (read when shown) */
  readonly name: string
  /** The part of Hubbub it needs on */
  feature?: FeatureId
  /** Nextcloud's unified search provider (Talk's messages and mail are searched their own way) */
  provider?: string
}

export const SEARCH_PARTS: SearchPartInfo[] = (
  [
    { id: 'messages' },
    { id: 'mail', feature: 'mail' },
    { id: 'files', feature: 'files', provider: 'files' },
    { id: 'calendar', feature: 'calendar', provider: 'calendar' },
    { id: 'contacts', feature: 'contacts', provider: 'contacts' },
    { id: 'notes', feature: 'notes', provider: 'notes' },
    { id: 'tasks', feature: 'tasks', provider: 'tasks' }
  ] as const
).map((p) => ({
  ...p,
  get name() {
    return t(`search.parts.${p.id}`)
  }
}))

/** The parts the search covers: chosen in Settings (all unless switched off), with their part on */
export function searchedParts(
  chosen: Partial<Record<SearchPart, boolean>>,
  features: Partial<Record<FeatureId, boolean>>
): SearchPart[] {
  return SEARCH_PARTS.filter((p) => chosen[p.id] !== false && (!p.feature || isOn(features, p.feature))).map(
    (p) => p.id
  )
}

/** What a result opens */
export type SearchTarget =
  | { kind: 'message'; token: string; messageId: number }
  | { kind: 'conversation'; token: string }
  | { kind: 'file'; path: string; fileId?: string; folder?: boolean }
  | { kind: 'event'; href: string }
  | { kind: 'contact'; uid: string; book: string }
  | { kind: 'note'; id: number }
  | { kind: 'mail'; messageId: string }
  | { kind: 'task'; list: string; uri: string }
  | { kind: 'link' }

/** The path of a result's link, without the server and index.php */
function pathOf(url: string): string {
  try {
    return new URL(url, 'http://server').pathname.replace(/^\/index\.php/, '')
  } catch {
    return ''
  }
}

/** base64 or base64url, as Nextcloud's apps write ids in their links */
function unbase64(s: string): string | null {
  try {
    const b = s.replace(/-/g, '+').replace(/_/g, '/')
    return atob(b + '='.repeat((4 - (b.length % 4)) % 4))
  } catch {
    return null
  }
}

/** What a unified search result is, to open it in its part of Hubbub; 'link' when Hubbub can't tell */
export function searchTarget(provider: string, e: UnifiedSearchEntry): SearchTarget {
  const a = e.attributes ?? {}
  const path = pathOf(e.resourceUrl)
  switch (provider) {
    case 'talk-message': {
      const id = Number(a.messageId)
      if (a.conversation && id) return { kind: 'message', token: a.conversation, messageId: id }
      const m = /\/call\/([a-z0-9]+)#message_(\d+)/i.exec(e.resourceUrl)
      return m ? { kind: 'message', token: m[1], messageId: Number(m[2]) } : { kind: 'link' }
    }
    case 'talk-conversations': {
      const token = a.conversation ?? /\/call\/([a-z0-9]+)/i.exec(path)?.[1]
      return token ? { kind: 'conversation', token } : { kind: 'link' }
    }
    case 'files':
      return a.path
        ? {
            kind: 'file',
            path: a.path,
            fileId: a.fileId,
            ...(e.icon === 'icon-folder' ? { folder: true } : {})
          }
        : { kind: 'link' }
    case 'calendar': {
      // /apps/calendar/edit/{the event's path in base64}
      const m = /\/apps\/calendar\/(?:.*\/)?edit\/(?:[a-z]+\/)?([A-Za-z0-9+/=_-]{8,})/.exec(path)
      const href = m ? unbase64(m[1]) : null
      return href && /\/remote\.php\/dav\/calendars\/.+\.ics$/i.test(href)
        ? { kind: 'event', href }
        : { kind: 'link' }
    }
    case 'contacts': {
      // /apps/contacts/direct/contact/{uid}~{address book}
      const m = /\/apps\/contacts\/direct\/contact\/([^/]+)$/.exec(path)
      const [uid, book] = m ? decodeURIComponent(m[1]).split('~') : []
      return uid && book ? { kind: 'contact', uid, book } : { kind: 'link' }
    }
    case 'notes': {
      const m = /\/apps\/notes\/note\/(\d+)/.exec(path)
      return m ? { kind: 'note', id: Number(m[1]) } : { kind: 'link' }
    }
    case 'mail': {
      // /apps/mail/open/{the Message-ID in base64}
      const m = /\/apps\/mail\/open\/([^/]+)$/.exec(path)
      const id = m ? unbase64(decodeURIComponent(m[1])) : null
      return id && /^<.+>$/.test(id) ? { kind: 'mail', messageId: id } : { kind: 'link' }
    }
    case 'tasks': {
      // /apps/tasks/calendars/{list}/tasks/{task's file} (also after a #)
      const m = /\/calendars\/([^/]+)\/tasks\/([^/?#]+)/.exec(e.resourceUrl)
      return m
        ? { kind: 'task', list: decodeURIComponent(m[1]), uri: decodeURIComponent(m[2]) }
        : { kind: 'link' }
    }
    default:
      return { kind: 'link' }
  }
}
