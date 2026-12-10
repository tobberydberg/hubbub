import type { HttpMethod, OcsResponse, QueryValue } from '@shared/ipc'
import { retryAfterMs } from '@renderer/lib/replay-status'
import {
  boardFromApi,
  cardBody,
  cardFromApi,
  commentFromApi,
  isoDate,
  labelFromApi,
  shareFromApi,
  stackFromApi,
  type CardFields,
  type DeckBoard,
  type DeckCard,
  type DeckComment,
  type DeckLabel,
  type DeckShare,
  type DeckStack,
  type ShareRights
} from '@renderer/lib/deck'
import { attachmentFromApi, type DeckAttachment } from '@renderer/lib/deck-attachments'
import { TalkError } from './talk'

// Nextcloud Deck's API: its REST API (v1.0) for boards, lists and cards, and its OCS API for comments and
// your Deck settings. Reading the boards carries the ETag they were read with: when nothing changed on
// any of them, the server says so (304) and nothing is read again.

const REST = '/index.php/apps/deck/api/v1.0'
const OCS = '/ocs/v2.php/apps/deck/api/v1.0'
/** Attachments: 1.1 has the files shared with a card from Files too */
const REST11 = '/index.php/apps/deck/api/v1.1'
const SHARES = '/ocs/v2.php/apps/files_sharing/api/v1/shares'
/** How Nextcloud shares a file with a Deck card */
const SHARE_TYPE_DECK = 12

type Raw = Record<string, unknown>

/** Your Deck settings (Deck's own: the same as in Nextcloud's Deck) */
export interface DeckConfig {
  /** Boards show in Calendar and Tasks (over CalDAV) */
  calendar: boolean
}

export function deck(accountId: string) {
  const call = async <T>(
    method: HttpMethod,
    path: string,
    opts: { body?: Record<string, unknown>; query?: Record<string, QueryValue>; ifNoneMatch?: string } = {}
  ): Promise<{ data: T; etag?: string; notModified: boolean }> => {
    const res: OcsResponse<T> = await window.hubbub.ocs<T>({ accountId, method, path, ...opts })
    if (res.status === 304) return { data: null as T, notModified: true }
    if (!res.ok) {
      const wait = retryAfterMs(res.headers?.['retry-after'])
      throw Object.assign(new TalkError(res.error || `HTTP ${res.status}`, res.status), {
        ...(wait !== undefined ? { retryAfterMs: wait } : {})
      })
    }
    return { data: res.data as T, etag: res.headers?.etag, notModified: false }
  }
  const data = async <T>(method: HttpMethod, path: string, body?: Record<string, unknown>): Promise<T> =>
    (await call<T>(method, path, body ? { body } : {})).data
  const card = (b: number, s: number, c: number): string => `${REST}/boards/${b}/stacks/${s}/cards/${c}`

  return {
    /** Your boards (also archived ones); null when none changed since `etag` */
    async boards(etag?: string): Promise<{ boards: DeckBoard[]; etag?: string } | null> {
      const res = await call<Raw[]>('GET', `${REST}/boards`, etag ? { ifNoneMatch: etag } : {})
      if (res.notModified) return null
      // A board deleted a moment ago is still listed, to restore on the web, until Deck lets go of it
      return { boards: (res.data ?? []).filter((b) => !b.deletedAt).map(boardFromApi), etag: res.etag }
    },
    /** A board with its labels, the people on it and its settings */
    board: async (id: number): Promise<DeckBoard> =>
      boardFromApi(await data<Raw>('GET', `${REST}/boards/${id}`)),
    createBoard: async (title: string, color: string): Promise<DeckBoard> =>
      boardFromApi(await data<Raw>('POST', `${REST}/boards`, { title, color })),
    updateBoard: async (b: DeckBoard, change: { title?: string; color?: string; archived?: boolean }) =>
      boardFromApi(
        await data<Raw>('PUT', `${REST}/boards/${b.id}`, {
          title: change.title ?? b.title,
          color: change.color ?? b.color,
          archived: change.archived ?? b.archived
        })
      ),
    deleteBoard: (id: number) => data<unknown>('DELETE', `${REST}/boards/${id}`),

    /** Shares a board with a person (0), a group (1) or a team (7) */
    addShare: async (boardId: number, type: number, uid: string, rights: ShareRights): Promise<DeckShare> =>
      shareFromApi(
        await data<Raw>('POST', `${REST}/boards/${boardId}/acl`, {
          type,
          participant: uid,
          permissionEdit: rights.edit,
          permissionShare: rights.share,
          permissionManage: rights.manage
        })
      ),
    updateShare: async (boardId: number, shareId: number, rights: ShareRights): Promise<DeckShare> =>
      shareFromApi(
        await data<Raw>('PUT', `${REST}/boards/${boardId}/acl/${shareId}`, {
          permissionEdit: rights.edit,
          permissionShare: rights.share,
          permissionManage: rights.manage
        })
      ),
    removeShare: (boardId: number, shareId: number) =>
      data<unknown>('DELETE', `${REST}/boards/${boardId}/acl/${shareId}`),

    /** A board's tags (Deck calls them labels); the colour without the # */
    createLabel: async (boardId: number, title: string, color: string): Promise<DeckLabel> =>
      labelFromApi(await data<Raw>('POST', `${REST}/boards/${boardId}/labels`, { title, color })),
    updateLabel: async (boardId: number, label: DeckLabel): Promise<DeckLabel> =>
      labelFromApi(
        await data<Raw>('PUT', `${REST}/boards/${boardId}/labels/${label.id}`, {
          title: label.title,
          color: label.color
        })
      ),
    deleteLabel: (boardId: number, labelId: number) =>
      data<unknown>('DELETE', `${REST}/boards/${boardId}/labels/${labelId}`),

    /** A board's lists with their cards (not the archived ones) */
    stacks: async (boardId: number): Promise<DeckStack[]> =>
      ((await data<Raw[]>('GET', `${REST}/boards/${boardId}/stacks`)) ?? []).map(stackFromApi),
    /** A board's archived cards, in their lists */
    archivedStacks: async (boardId: number): Promise<DeckStack[]> =>
      ((await data<Raw[]>('GET', `${REST}/boards/${boardId}/stacks/archived`)) ?? []).map(stackFromApi),
    createStack: async (boardId: number, title: string, order: number): Promise<DeckStack> =>
      stackFromApi(await data<Raw>('POST', `${REST}/boards/${boardId}/stacks`, { title, order })),
    updateStack: async (s: DeckStack, title: string): Promise<DeckStack> =>
      stackFromApi(
        await data<Raw>('PUT', `${REST}/boards/${s.boardId}/stacks/${s.id}`, { title, order: s.order })
      ),
    deleteStack: (s: DeckStack) => data<unknown>('DELETE', `${REST}/boards/${s.boardId}/stacks/${s.id}`),
    /**
     * Moves a list to a place among the board's lists (as it ends up): Deck numbers the others again
     * around it. A Deck without that (older than its OCS API for lists) gets each list's place written.
     */
    reorderStack: async (
      boardId: number,
      stackId: number,
      index: number,
      all: DeckStack[]
    ): Promise<void> => {
      try {
        await data<unknown>('PUT', `${OCS}/stacks/${stackId}/reorder`, { order: index, boardId })
      } catch (err) {
        if (!(err instanceof TalkError) || (err.status !== 404 && err.status !== 405)) throw err
        for (const s of all)
          await data<unknown>('PUT', `${REST}/boards/${boardId}/stacks/${s.id}`, {
            title: s.title,
            order: s.order
          })
      }
    },
    /** Makes a list the board's "done" list (cards in it, and moved into it, are done), or no longer */
    setDoneStack: (boardId: number, stackId: number, isDone: boolean) =>
      data<unknown>('PUT', `${OCS}/stacks/${stackId}/done`, { boardId, isDone }),

    getCard: async (b: number, s: number, c: number): Promise<DeckCard> =>
      cardFromApi(await data<Raw>('GET', card(b, s, c))),
    createCard: async (
      b: number,
      s: number,
      order: number,
      fields: Partial<CardFields> & { title: string }
    ): Promise<DeckCard> =>
      cardFromApi(
        await data<Raw>('POST', `${REST}/boards/${b}/stacks/${s}/cards`, {
          title: fields.title,
          type: 'plain',
          order,
          description: fields.description ?? '',
          duedate: isoDate(fields.due ?? null)
        })
      ),
    /** Writes the whole card (Deck empties what's left out); `archiving` when that changes */
    updateCard: async (b: number, c: DeckCard, archiving = false): Promise<DeckCard> =>
      cardFromApi(await data<Raw>('PUT', card(b, c.stackId, c.id), cardBody(c, archiving))),
    /** Moves a card to a place in a list (its own or another): Deck finds it by the list it goes to */
    reorderCard: (b: number, cardId: number, toStackId: number, index: number) =>
      data<unknown>('PUT', `${card(b, toStackId, cardId)}/reorder`, { stackId: toStackId, order: index }),
    deleteCard: (b: number, s: number, c: number) => data<unknown>('DELETE', card(b, s, c)),
    assignLabel: (b: number, s: number, c: number, labelId: number, on: boolean) =>
      data<unknown>('PUT', `${card(b, s, c)}/${on ? 'assignLabel' : 'removeLabel'}`, { labelId }),
    assignUser: (b: number, s: number, c: number, userId: string, on: boolean) =>
      data<unknown>('PUT', `${card(b, s, c)}/${on ? 'assignUser' : 'unassignUser'}`, { userId, type: 0 }),

    /** A card's attachments (not those deleted) */
    attachments: async (b: number, s: number, c: number): Promise<DeckAttachment[]> =>
      ((await data<Raw[]>('GET', `${REST11}/boards/${b}/stacks/${s}/cards/${c}/attachments`)) ?? [])
        .map(attachmentFromApi)
        .filter((a): a is DeckAttachment => a !== null),
    /** Takes an attachment off a card: a file from Files stays in Files (only its share with the card goes) */
    deleteAttachment: (b: number, s: number, c: number, a: Pick<DeckAttachment, 'type' | 'id'>) =>
      data<unknown>(
        'DELETE',
        `${REST11}/boards/${b}/stacks/${s}/cards/${c}/attachments/${encodeURIComponent(a.type)}/${a.id}`
      ),
    /** Attaches a file of yours in Files to a card: shares it with the card, as Deck on the web does */
    attachFromFiles: (cardId: number, path: string) =>
      data<unknown>('POST', SHARES, { path, shareType: SHARE_TYPE_DECK, shareWith: String(cardId) }),

    /** A card's comments, newest first */
    comments: async (cardId: number): Promise<DeckComment[]> =>
      (
        (await call<Raw[]>('GET', `${OCS}/cards/${cardId}/comments`, { query: { limit: 100 } })).data ?? []
      ).map(commentFromApi),
    addComment: async (cardId: number, message: string): Promise<DeckComment> =>
      commentFromApi(await data<Raw>('POST', `${OCS}/cards/${cardId}/comments`, { message })),
    deleteComment: (cardId: number, commentId: number) =>
      data<unknown>('DELETE', `${OCS}/cards/${cardId}/comments/${commentId}`),

    /** Your Deck settings */
    config: async (): Promise<DeckConfig> => {
      const c = (await data<Raw>('GET', `${OCS}/config`)) ?? {}
      return { calendar: c.calendar !== false }
    },
    /** One of your Deck settings: "calendar" for all boards, "board:<id>:calendar" for one */
    setConfig: (key: string, value: boolean) => data<unknown>('POST', `${OCS}/config/${key}`, { value })
  }
}

export type DeckApi = ReturnType<typeof deck>
