import { t } from '@renderer/i18n'
import type { HttpMethod, OcsResponse, QueryValue } from '@shared/ipc'
import { retryAfterMs } from '@renderer/lib/replay-status'
import { TalkError } from './talk'

// Nextcloud Notes (its API 1.x): your notes, each a Markdown file in your Notes folder. Changes carry the
// version they were made to (If-Match), so one made elsewhere meanwhile isn't overwritten (412).

const API = '/index.php/apps/notes/api/v1'

export interface Note {
  id: number
  etag: string
  readonly: boolean
  /** Unix time */
  modified: number
  title: string
  category: string
  favorite: boolean
  /** Left out in lists */
  content?: string
}

/** A note changed elsewhere since it was read */
export class NoteConflict extends Error {}

export function notes(accountId: string) {
  const call = async <T>(
    method: HttpMethod,
    path: string,
    opts: { query?: Record<string, QueryValue>; body?: Record<string, unknown>; ifMatch?: string } = {}
  ): Promise<T> => {
    const res: OcsResponse<T> = await window.hubbub.ocs<T>({
      accountId,
      method,
      path: `${API}${path}`,
      ...opts
    })
    if (res.status === 412) throw new NoteConflict(t('notices:notesApi.changedElsewhere'))
    if (!res.ok) {
      // How long a busy server asked to wait goes with the error (changes made offline wait that long)
      const wait = retryAfterMs(res.headers?.['retry-after'])
      throw Object.assign(new TalkError(res.error || `HTTP ${res.status}`, res.status), {
        ...(wait !== undefined ? { retryAfterMs: wait } : {})
      })
    }
    return res.data as T
  }
  return {
    /** All notes, without their text */
    list: () => call<Note[]>('GET', '/notes', { query: { exclude: 'content' } }),
    /** All notes with their text (to keep them on this computer) */
    listWithText: () => call<Note[]>('GET', '/notes'),
    get: (id: number) => call<Note>('GET', `/notes/${id}`),
    create: (note: { title: string; content: string; category?: string }) =>
      call<Note>('POST', '/notes', { body: note }),
    /** A change to the version `etag`; NoteConflict when it changed elsewhere meanwhile */
    update: (
      id: number,
      change: { title?: string; content?: string; category?: string; favorite?: boolean },
      etag?: string
    ) =>
      call<Note>('PUT', `/notes/${id}`, {
        body: change,
        ifMatch: etag ? `"${etag.replace(/"/g, '')}"` : undefined
      }),
    remove: (id: number) => call<unknown>('DELETE', `/notes/${id}`)
  }
}

/** A note's title from its text: the first line, without Markdown's heading marks */
export function titleOf(content: string): string {
  const line = content
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  const title = (line ?? '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_`~[\]]/g, '')
    .replace(/[/\\:]/g, ' ')
    .trim()
    .slice(0, 100)
  return title || t('notices:notes.newNote')
}
