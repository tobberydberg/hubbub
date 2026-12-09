import { t } from '@renderer/i18n'
import { create } from 'zustand'
import { deck, type DeckConfig } from '@renderer/api/deck'
import { errorStatus, shouldRetry } from '@renderer/lib/replay-status'
import { errorText, isConnectionError } from '@renderer/lib/connection'
import type { ReplayOutcome } from '@renderer/lib/offline-queue'
import {
  cardPlace,
  changedFields,
  fieldsOf,
  findCard,
  mergeCardChange,
  moveCard,
  sortStacks,
  withFields,
  withPendingCards,
  type CardCreate,
  type CardFields,
  type CardMove,
  type CardUpdate,
  type DeckBoard,
  type DeckCard,
  type DeckChange,
  type DeckComment,
  type DeckStack
} from '@renderer/lib/deck'
import { setApp, showToast, useApp } from '@renderer/store/app'
import {
  cacheGet,
  cachePut,
  editQueue,
  nowOrLater,
  pendingChanges,
  queueChange,
  registerReplay,
  serverReachable,
  showingCached,
  type PendingChange
} from './offline'

// Nextcloud Deck in Hubbub: your boards, a board's lists of cards, and a card's details and comments. The
// same boards as in Deck on the web and on your phone. The boards are read again now and then while Deck
// shows, with the ETag they were read with, so nothing is read when nothing changed; a board shown is
// read again when it changed.
//
// Cards can be made, changed, moved and deleted without a connection: the change shows at once, and is
// sent when the server can be reached again. Deck can't refuse a change made to an older version, so a
// change is made field by field over the card as it is on the server then: a field changed elsewhere
// meanwhile is never overwritten (the change is reported instead). Boards, lists, labels, people and
// comments need the connection.

export interface AccountDeck {
  boards: DeckBoard[]
  /** What the boards were read with, to ask whether any changed */
  etag?: string
  loading: boolean
  error?: string
  /** The board shown; null: the list of boards */
  open: number | null
  /** Per board: its lists with their cards, with the changes waiting */
  stacks: Record<number, DeckStack[]>
  /** Per board: the version its lists were read at (its ETag) */
  read: Record<number, string>
  /** Per board: its archived cards, in their lists, while they're shown */
  archived: Record<number, DeckStack[]>
  showArchivedCards: boolean
  showArchivedBoards: boolean
  /** The card whose details show */
  card: number | null
  /** Per card: its comments, newest first */
  comments: Record<number, DeckComment[]>
  /** Your Deck settings, once read */
  config?: DeckConfig
  /** A board's dialog open (whom it's shared with, or its tags) */
  dialog?: BoardDialog | null
}

export interface BoardDialog {
  kind: 'sharing' | 'tags'
  boardId: number
}

const empty = (): AccountDeck => ({
  boards: [],
  loading: false,
  open: null,
  stacks: {},
  read: {},
  archived: {},
  showArchivedCards: false,
  showArchivedBoards: false,
  card: null,
  comments: {}
})

export const useDeck = create<{ accounts: Record<string, AccountDeck> }>(() => ({ accounts: {} }))

export const deckOf = (accountId: string): AccountDeck => useDeck.getState().accounts[accountId] ?? empty()

export const patch = (
  accountId: string,
  p: Partial<AccountDeck> | ((a: AccountDeck) => Partial<AccountDeck>)
): void =>
  useDeck.setState((s) => {
    const now = s.accounts[accountId] ?? empty()
    return { accounts: { ...s.accounts, [accountId]: { ...now, ...(typeof p === 'function' ? p(now) : p) } } }
  })

/** Whether the server has Deck with the API Hubbub uses (1.0) */
export const hasDeck = (accountId: string): boolean =>
  !!useApp.getState().accounts[accountId]?.caps?.deck?.apiVersions?.includes('1.0')

/** The link to a board or a card in Deck on the web */
export function deckWebLink(accountId: string, boardId?: number | null, cardId?: number | null): string {
  const base = `${(useApp.getState().accounts[accountId]?.info.serverUrl ?? '').replace(/\/+$/, '')}/apps/deck/`
  if (!boardId) return base
  return `${base}board/${boardId}${cardId && cardId > 0 ? `/card/${cardId}` : ''}`
}

export const openInDeckWeb = (accountId: string, boardId?: number | null, cardId?: number | null): void =>
  void window.hubbub.app.openNextcloud(accountId, deckWebLink(accountId, boardId, cardId))

// Kept on this computer

const BUCKET = 'deck'
const boardKey = (id: number): string => `board:${id}`

const keepTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** How many times a board's lists changed here, so a read begun before a change doesn't undo it */
const changes = new Map<string, number>()
const changeCount = (accountId: string, boardId: number): number =>
  changes.get(`${accountId}/${boardId}`) ?? 0

/** Keeps the boards and a board's lists as shown (a moment later: changes come in runs) */
export function keep(accountId: string, boardId?: number): void {
  const key = `${accountId}/${boardId ?? ''}`
  if (boardId !== undefined) changes.set(key, changeCount(accountId, boardId) + 1)
  clearTimeout(keepTimers.get(key))
  keepTimers.set(
    key,
    setTimeout(() => {
      const a = deckOf(accountId)
      if (boardId === undefined) void cachePut(accountId, BUCKET, 'boards', a.boards)
      else if (a.stacks[boardId]) void cachePut(accountId, BUCKET, boardKey(boardId), a.stacks[boardId])
    }, 1000)
  )
}

const pendingDeck = (accountId: string): DeckChange[] =>
  pendingChanges(accountId).filter((c) => c.kind.startsWith('deck.')) as unknown as DeckChange[]

/** A board's lists as read, with the changes waiting */
const withPending = (accountId: string, boardId: number, stacks: DeckStack[]): DeckStack[] =>
  sortStacks(withPendingCards(stacks, boardId, pendingDeck(accountId)))

// Reading

const reading = new Map<string, Promise<void>>()

/** Reads the boards again (nothing when none changed), and the one shown when it changed */
export function loadBoards(accountId: string): Promise<void> {
  const now = reading.get(accountId)
  if (now) return now
  const run = readBoards(accountId).finally(() => reading.delete(accountId))
  reading.set(accountId, run)
  return run
}

async function readBoards(accountId: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  if (!a) return
  if (a.status !== 'online') {
    if (!deckOf(accountId).boards.length) await showKeptBoards(accountId)
    return
  }
  const before = deckOf(accountId)
  patch(accountId, { loading: !before.boards.length })
  try {
    const got = await deck(accountId).boards(before.boards.length ? before.etag : undefined)
    if (got) {
      // What was read of a board (its labels, its people) stays until it's read again
      const known = new Map(before.boards.map((b) => [b.id, b]))
      const boards = got.boards.map((b) => {
        const k = known.get(b.id)
        return k
          ? { ...b, labels: b.labels.length ? b.labels : k.labels, users: k.users, calendar: k.calendar }
          : b
      })
      patch(accountId, { boards, etag: got.etag, loading: false, error: undefined })
      keep(accountId)
    } else patch(accountId, { loading: false, error: undefined })
    showingCached(accountId, 'deck', false)
    const open = deckOf(accountId).open
    const board = deckOf(accountId).boards.find((b) => b.id === open)
    if (open !== null && board && deckOf(accountId).read[open] !== board.etag)
      await loadBoard(accountId, open)
  } catch (err) {
    if (isConnectionError(err) && (await showKeptBoards(accountId))) return
    patch(accountId, { loading: false, error: errorText(err) })
  }
}

/** Shows the boards kept on this computer; false when none are */
async function showKeptBoards(accountId: string): Promise<boolean> {
  const boards = await cacheGet<DeckBoard[]>(accountId, BUCKET, 'boards')
  if (!boards) {
    patch(accountId, { loading: false })
    return false
  }
  patch(accountId, { boards, loading: false, error: undefined })
  showingCached(accountId, 'deck', true)
  const open = deckOf(accountId).open
  if (open !== null && !deckOf(accountId).stacks[open]) await showKeptBoard(accountId, open)
  return true
}

async function showKeptBoard(accountId: string, boardId: number): Promise<boolean> {
  const stacks = await cacheGet<DeckStack[]>(accountId, BUCKET, boardKey(boardId))
  if (!stacks) return false
  patch(accountId, (a) => ({ stacks: { ...a.stacks, [boardId]: withPending(accountId, boardId, stacks) } }))
  showingCached(accountId, 'deck', true)
  return true
}

/** Reads a board (its labels, people and settings) and its lists of cards */
export async function loadBoard(accountId: string, boardId: number): Promise<void> {
  if (!serverReachable(accountId)) {
    await showKeptBoard(accountId, boardId)
    return
  }
  const api = deck(accountId)
  const before = changeCount(accountId, boardId)
  try {
    const showArchived = deckOf(accountId).showArchivedCards
    const [board, stacks, archived] = await Promise.all([
      api.board(boardId),
      api.stacks(boardId),
      showArchived ? api.archivedStacks(boardId) : Promise.resolve(null)
    ])
    // Changed here while it was read: what was read is older than what shows; read again in a moment
    if (changeCount(accountId, boardId) !== before) {
      reloadSoon(accountId, boardId)
      return
    }
    patch(accountId, (a) => ({
      boards: a.boards.some((b) => b.id === boardId)
        ? a.boards.map((b) => (b.id === boardId ? board : b))
        : [...a.boards, board],
      stacks: { ...a.stacks, [boardId]: withPending(accountId, boardId, stacks) },
      read: { ...a.read, [boardId]: board.etag },
      ...(archived ? { archived: { ...a.archived, [boardId]: archived } } : {}),
      error: undefined
    }))
    keep(accountId, boardId)
  } catch (err) {
    if (isConnectionError(err) && (await showKeptBoard(accountId, boardId))) return
    if (errorStatus(err) === 403 || errorStatus(err) === 404) {
      // Deleted, or no longer shared with you
      patch(accountId, (a) => ({ open: a.open === boardId ? null : a.open }))
      showToast(t('deck:deck.notices.boardGone'), 'error')
      void loadBoards(accountId)
      return
    }
    patch(accountId, { error: errorText(err) })
  }
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined

/** Reads the board shown again in a moment (after changes, to have the server's order and versions) */
function reloadSoon(accountId: string, boardId: number): void {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => {
    if (deckOf(accountId).open === boardId) void loadBoard(accountId, boardId)
  }, 1500)
}

// What shows

/** Shows Deck (the list of boards, or a board) */
export function showDeck(accountId: string): void {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.view = 'deck'
    s.rhs = null
  })
}

/** Shows a board (null: the list of boards) */
export function showBoard(accountId: string, boardId: number | null): void {
  patch(accountId, { open: boardId, card: null })
  if (boardId !== null) void loadBoard(accountId, boardId)
}

/** Shows a card's details (null: none) */
export function openCard(accountId: string, cardId: number | null): void {
  patch(accountId, { card: cardId })
  if (cardId !== null && cardId > 0) void loadComments(accountId, cardId)
}

/** Shows a card in Deck: its board, with its details (from Tasks or Calendar) */
export function showDeckCard(accountId: string, boardId: number, cardId: number | null): void {
  showDeck(accountId)
  patch(accountId, { open: boardId, card: cardId })
  void loadBoards(accountId).then(() => loadBoard(accountId, boardId))
  if (cardId) void loadComments(accountId, cardId)
}

export function setShowArchivedBoards(accountId: string, on: boolean): void {
  patch(accountId, { showArchivedBoards: on })
}

/** Shows the archived cards of the board shown too, or no longer */
export async function setShowArchivedCards(accountId: string, on: boolean): Promise<void> {
  patch(accountId, { showArchivedCards: on })
  const open = deckOf(accountId).open
  if (!on || open === null) return
  if (!serverReachable(accountId)) {
    showToast(t('deck:deck.notices.needsConnection'), 'error')
    return
  }
  try {
    const archived = await deck(accountId).archivedStacks(open)
    patch(accountId, (a) => ({ archived: { ...a.archived, [open]: archived } }))
  } catch (err) {
    showToast(t('deck:deck.notices.failed', { error: errorText(err) }), 'error')
  }
}

// Changes that need the connection: boards, lists, labels, people, comments

/** Makes a change on the server, saying why when it can't; whether it was made */
export async function online<T>(accountId: string, what: () => Promise<T>): Promise<T | null> {
  if (!serverReachable(accountId)) {
    showToast(t('deck:deck.notices.needsConnection'), 'error')
    return null
  }
  try {
    return await what()
  } catch (err) {
    showToast(t('deck:deck.notices.failed', { error: errorText(err) }), 'error')
    return null
  }
}

export async function createBoard(accountId: string, title: string, color: string): Promise<boolean> {
  const board = await online(accountId, () => deck(accountId).createBoard(title.trim(), color))
  if (!board) return false
  patch(accountId, (a) => ({ boards: [...a.boards, board] }))
  showBoard(accountId, board.id)
  void loadBoards(accountId)
  return true
}

export async function updateBoard(
  accountId: string,
  board: DeckBoard,
  change: { title?: string; color?: string; archived?: boolean }
): Promise<boolean> {
  const next = await online(accountId, () => deck(accountId).updateBoard(board, change))
  if (!next) return false
  patch(accountId, (a) => ({
    boards: a.boards.map((b) => (b.id === board.id ? { ...b, ...change, etag: next.etag } : b))
  }))
  keep(accountId)
  return true
}

/** Asks, then deletes a board (Deck keeps it a while to restore on the web) */
export function deleteBoard(accountId: string, board: DeckBoard): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck.confirm.deleteBoardTitle', { title: board.title }),
      body: t('deck:deck.confirm.deleteBoardBody'),
      confirmLabel: t('deck:deck.confirm.deleteBoard'),
      danger: true,
      onConfirm: async () => {
        if ((await online(accountId, () => deck(accountId).deleteBoard(board.id))) === null) return
        patch(accountId, (a) => ({
          boards: a.boards.filter((b) => b.id !== board.id),
          open: a.open === board.id ? null : a.open
        }))
        keep(accountId)
      }
    }
  })
}

/**
 * Shows a board in Calendar and Tasks, or not (Deck's own setting for the board); whether it changed (then
 * Tasks reads its lists again)
 */
export async function setBoardCalendar(accountId: string, board: DeckBoard, on: boolean): Promise<boolean> {
  if ((await online(accountId, () => deck(accountId).setConfig(`board:${board.id}:calendar`, on))) === null)
    return false
  patch(accountId, (a) => ({ boards: a.boards.map((b) => (b.id === board.id ? { ...b, calendar: on } : b)) }))
  return true
}

export async function createStack(accountId: string, boardId: number, title: string): Promise<boolean> {
  const stacks = deckOf(accountId).stacks[boardId] ?? []
  const order = stacks.reduce((n, s) => Math.max(n, s.order + 1), 0)
  const stack = await online(accountId, () => deck(accountId).createStack(boardId, title.trim(), order))
  if (!stack) return false
  patch(accountId, (a) => ({ stacks: { ...a.stacks, [boardId]: [...(a.stacks[boardId] ?? []), stack] } }))
  keep(accountId, boardId)
  return true
}

export async function renameStack(accountId: string, stack: DeckStack, title: string): Promise<boolean> {
  const next = await online(accountId, () => deck(accountId).updateStack(stack, title.trim()))
  if (!next) return false
  patch(accountId, (a) => ({
    stacks: {
      ...a.stacks,
      [stack.boardId]: (a.stacks[stack.boardId] ?? []).map((s) =>
        s.id === stack.id ? { ...s, title: next.title } : s
      )
    }
  }))
  keep(accountId, stack.boardId)
  return true
}

/** Asks, then deletes a list with its cards */
export function deleteStack(accountId: string, stack: DeckStack): void {
  const n = stack.cards.length
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck.confirm.deleteListTitle', { title: stack.title }),
      body: n
        ? t('deck:deck.confirm.deleteListBodyCards', { count: n })
        : t('deck:deck.confirm.deleteListBody'),
      confirmLabel: t('deck:deck.confirm.deleteList'),
      danger: true,
      onConfirm: async () => {
        if ((await online(accountId, () => deck(accountId).deleteStack(stack))) === null) return
        patch(accountId, (a) => ({
          stacks: {
            ...a.stacks,
            [stack.boardId]: (a.stacks[stack.boardId] ?? []).filter((s) => s.id !== stack.id)
          }
        }))
        keep(accountId, stack.boardId)
      }
    }
  })
}

/** Puts a label on a card, or takes it off */
export async function toggleLabel(
  accountId: string,
  boardId: number,
  card: DeckCard,
  labelId: number
): Promise<void> {
  const on = !card.labels.some((l) => l.id === labelId)
  const label = deckOf(accountId)
    .boards.find((b) => b.id === boardId)
    ?.labels.find((l) => l.id === labelId)
  if (!label || card.id < 0) return
  const done = await online(accountId, () =>
    deck(accountId).assignLabel(boardId, card.stackId, card.id, labelId, on)
  )
  if (done === null) return
  replaceCard(accountId, boardId, card.id, (c) => ({
    ...c,
    labels: on ? [...c.labels, label] : c.labels.filter((l) => l.id !== labelId)
  }))
}

/** Assigns a card to someone on the board, or no longer */
export async function toggleAssignee(
  accountId: string,
  boardId: number,
  card: DeckCard,
  uid: string
): Promise<void> {
  const on = !card.assigned.some((u) => u.uid === uid)
  const user = deckOf(accountId)
    .boards.find((b) => b.id === boardId)
    ?.users.find((u) => u.uid === uid)
  if (!user || card.id < 0) return
  const done = await online(accountId, () =>
    deck(accountId).assignUser(boardId, card.stackId, card.id, uid, on)
  )
  if (done === null) return
  replaceCard(accountId, boardId, card.id, (c) => ({
    ...c,
    assigned: on ? [...c.assigned, user] : c.assigned.filter((u) => u.uid !== uid)
  }))
}

export async function loadComments(accountId: string, cardId: number): Promise<void> {
  if (!serverReachable(accountId) || cardId < 0) return
  try {
    const comments = await deck(accountId).comments(cardId)
    patch(accountId, (a) => ({ comments: { ...a.comments, [cardId]: comments } }))
  } catch (err) {
    console.warn('[deck] comments', err)
  }
}

export async function addComment(
  accountId: string,
  boardId: number,
  cardId: number,
  message: string
): Promise<boolean> {
  const comment = await online(accountId, () => deck(accountId).addComment(cardId, message.trim()))
  if (!comment) return false
  patch(accountId, (a) => ({
    comments: { ...a.comments, [cardId]: [comment, ...(a.comments[cardId] ?? [])] }
  }))
  replaceCard(accountId, boardId, cardId, (c) => ({ ...c, comments: c.comments + 1 }))
  return true
}

export async function deleteComment(
  accountId: string,
  boardId: number,
  cardId: number,
  commentId: number
): Promise<void> {
  if ((await online(accountId, () => deck(accountId).deleteComment(cardId, commentId))) === null) return
  patch(accountId, (a) => ({
    comments: { ...a.comments, [cardId]: (a.comments[cardId] ?? []).filter((c) => c.id !== commentId) }
  }))
  replaceCard(accountId, boardId, cardId, (c) => ({ ...c, comments: Math.max(0, c.comments - 1) }))
}

// Your Deck settings

export async function loadDeckConfig(accountId: string): Promise<DeckConfig | null> {
  if (!serverReachable(accountId)) return deckOf(accountId).config ?? null
  try {
    const config = await deck(accountId).config()
    patch(accountId, { config })
    return config
  } catch (err) {
    console.warn('[deck] settings', err)
    return null
  }
}

/**
 * Shows Deck's boards in Calendar and Tasks, or not: Deck's own setting, the same as on the web; whether
 * it changed (then Tasks reads its lists again)
 */
export async function setDeckCalendar(accountId: string, on: boolean): Promise<boolean> {
  const before = deckOf(accountId).config
  patch(accountId, { config: { ...before, calendar: on } })
  if ((await online(accountId, () => deck(accountId).setConfig('calendar', on))) === null) {
    patch(accountId, { config: before })
    return false
  }
  return true
}

/**
 * Marks a card done, or not, from Tasks or Calendar (where Deck's boards show as task lists, read-only):
 * through Deck, on the card as it is now. Needs the connection; whether it was made.
 */
export async function setDeckCardDone(
  accountId: string,
  boardId: number,
  stackId: number,
  cardId: number,
  done: boolean
): Promise<boolean> {
  const made = await online(accountId, async () => {
    const api = deck(accountId)
    const card = await api.getCard(boardId, stackId, cardId)
    if (!!card.done === done) return card
    return api.updateCard(boardId, withFields(card, { done: done ? Date.now() : null }))
  })
  if (!made) return false
  replaceCard(accountId, boardId, cardId, () => made)
  return true
}

// Cards: shown at once, sent now or when the connection is back

/** Raised when a field changed here was changed elsewhere too, meanwhile */
class Changed extends Error {}

/** Puts a card as it is now in place of the one before, wherever it is on the board */
export function replaceCard(
  accountId: string,
  boardId: number,
  cardId: number,
  fn: (c: DeckCard) => DeckCard | null
): void {
  patch(accountId, (a) => {
    const map = (stacks: DeckStack[] | undefined): DeckStack[] | undefined =>
      stacks?.map((s) => ({
        ...s,
        cards: s.cards.flatMap((c) => {
          if (c.id !== cardId) return [c]
          const next = fn(c)
          return next ? [next] : []
        })
      }))
    return {
      stacks: { ...a.stacks, [boardId]: map(a.stacks[boardId]) ?? [] },
      ...(a.archived[boardId] ? { archived: { ...a.archived, [boardId]: map(a.archived[boardId])! } } : {})
    }
  })
  keep(accountId, boardId)
}

const cardTarget = (cardId: number): string => `deck-card:${cardId}`

/** Folds a later change to a card's fields into an earlier one (made offline, or changed offline) */
const foldFields = (earlier: unknown, later: unknown): unknown => {
  const e = earlier as CardCreate | CardUpdate
  const l = later as CardUpdate
  return { ...e, fields: { ...e.fields, ...l.fields } }
}

/**
 * Writes a change to a card's fields over the card as the server has it now: a field changed elsewhere
 * meanwhile (since `base`) isn't overwritten; then nothing is, and Changed is raised
 */
async function sendUpdate(accountId: string, u: CardUpdate): Promise<DeckCard> {
  const api = deck(accountId)
  const now = await api.getCard(u.boardId, u.stackId, u.cardId)
  const merged = mergeCardChange(u.base, u.fields, fieldsOf(now))
  if ('conflict' in merged) throw new Changed(merged.conflict.join(', '))
  const next = withFields(now, merged.fields)
  return api.updateCard(u.boardId, next, next.archived !== now.archived)
}

/** Changes a card's fields (title, description, due date, done, archived) */
export async function saveCard(
  accountId: string,
  boardId: number,
  card: DeckCard,
  change: Partial<CardFields>
): Promise<boolean> {
  const fields = changedFields(fieldsOf(card), change)
  if (!Object.keys(fields).length) return true
  replaceCard(accountId, boardId, card.id, (c) => withFields(c, fields))
  const data: CardUpdate = { boardId, stackId: card.stackId, cardId: card.id, base: fieldsOf(card), fields }
  const change_ = {
    target: cardTarget(card.id),
    kind: 'deck.card',
    op: 'update' as const,
    label: t('deck:deck.labels.changed', { title: fields.title ?? card.title }),
    data
  }
  // Made offline and not sent yet: the change is part of making it
  if (card.id < 0) {
    await queueChange(accountId, change_, foldFields)
    return true
  }
  try {
    let written: DeckCard | null = null
    const later = await nowOrLater(
      accountId,
      serverReachable(accountId),
      async () => void (written = await sendUpdate(accountId, data)),
      change_,
      foldFields
    )
    const got = written as DeckCard | null
    if (!later && got) replaceCard(accountId, boardId, card.id, () => got)
    if ('archived' in fields) reloadSoon(accountId, boardId)
    return true
  } catch (err) {
    failed(accountId, boardId, err)
    return false
  }
}

export const setCardDone = (
  accountId: string,
  boardId: number,
  card: DeckCard,
  done: boolean
): Promise<boolean> => saveCard(accountId, boardId, card, { done: done ? Date.now() : null })

export const archiveCard = (
  accountId: string,
  boardId: number,
  card: DeckCard,
  archived: boolean
): Promise<boolean> => saveCard(accountId, boardId, card, { archived })

/** A new card at the end of a list; its id, or null */
export async function createCard(
  accountId: string,
  boardId: number,
  stackId: number,
  title: string
): Promise<number | null> {
  const stack = deckOf(accountId).stacks[boardId]?.find((s) => s.id === stackId)
  const text = title.trim()
  if (!stack || !text) return null
  const order = stack.cards.length
  if (serverReachable(accountId)) {
    try {
      const card = await deck(accountId).createCard(boardId, stackId, order, { title: text })
      insertCard(accountId, boardId, card)
      return card.id
    } catch (err) {
      if (!isConnectionError(err)) {
        showToast(t('deck:deck.notices.failed', { error: errorText(err) }), 'error')
        return null
      }
    }
  }
  // Offline: shown now, made in Deck when the connection is back
  const owner = useApp.getState().accounts[accountId]?.info.userId ?? ''
  const id = -Date.now()
  const data: CardCreate = { boardId, stackId, cardId: id, order, owner, fields: { title: text } }
  patch(accountId, (a) => ({
    stacks: {
      ...a.stacks,
      [boardId]: withPendingCards(a.stacks[boardId] ?? [], boardId, [
        { kind: 'deck.card', op: 'create', data }
      ])
    }
  }))
  keep(accountId, boardId)
  await queueChange(accountId, {
    target: cardTarget(id),
    kind: 'deck.card',
    op: 'create',
    label: t('deck:deck.labels.added', { title: text }),
    data
  })
  return id
}

function insertCard(accountId: string, boardId: number, card: DeckCard): void {
  patch(accountId, (a) => {
    const stacks = (a.stacks[boardId] ?? []).map((s) =>
      s.id === card.stackId && !s.cards.some((c) => c.id === card.id)
        ? { ...s, cards: [...s.cards, card] }
        : s
    )
    return { stacks: { ...a.stacks, [boardId]: moveCard(stacks, card.id, card.stackId, card.order) } }
  })
  keep(accountId, boardId)
}

/** Moves a card to a place in a list (its own or another), as dragging or the keyboard does */
export async function moveCardTo(
  accountId: string,
  boardId: number,
  cardId: number,
  toStackId: number,
  index: number
): Promise<void> {
  const stacks = deckOf(accountId).stacks[boardId] ?? []
  const from = cardPlace(stacks, cardId)
  const card = findCard(stacks, cardId)
  if (!from || !card || (from.stackId === toStackId && from.index === index)) return
  // Into Deck's done list it's done; out of it, no longer (as Deck does it)
  const target = stacks.find((s) => s.id === toStackId)
  const source = stacks.find((s) => s.id === from.stackId)
  const done =
    from.stackId === toStackId
      ? card.done
      : target?.doneColumn
        ? (card.done ?? Date.now())
        : source?.doneColumn
          ? null
          : card.done
  patch(accountId, (a) => ({
    stacks: {
      ...a.stacks,
      [boardId]: moveCard(a.stacks[boardId] ?? [], cardId, toStackId, index).map((s) => ({
        ...s,
        cards: s.cards.map((c) => (c.id === cardId ? { ...c, done } : c))
      }))
    }
  }))
  keep(accountId, boardId)
  // Made offline and not sent yet: it's made in its new place
  if (cardId < 0) {
    await editQueue(accountId, (q) =>
      q.map((c) =>
        c.target === cardTarget(cardId) && c.op === 'create'
          ? { ...c, data: { ...(c.data as CardCreate), stackId: toStackId, order: index } }
          : c
      )
    )
    return
  }
  const data: CardMove = { boardId, cardId, fromStackId: from.stackId, toStackId, index }
  try {
    const later = await nowOrLater(
      accountId,
      serverReachable(accountId),
      () => deck(accountId).reorderCard(boardId, cardId, toStackId, index),
      {
        target: cardTarget(cardId),
        kind: 'deck.move',
        op: 'move',
        label: t('deck:deck.labels.moved', { title: card.title }),
        data
      }
    )
    if (!later) reloadSoon(accountId, boardId)
  } catch (err) {
    failed(accountId, boardId, err)
  }
}

/** Asks, then deletes a card */
export function deleteCard(accountId: string, boardId: number, card: DeckCard): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck.confirm.deleteCardTitle', { title: card.title }),
      body: t('deck:deck.confirm.deleteCardBody'),
      confirmLabel: t('deck:deck.confirm.deleteCard'),
      danger: true,
      onConfirm: () => void removeCard(accountId, boardId, card)
    }
  })
}

export async function removeCard(accountId: string, boardId: number, card: DeckCard): Promise<void> {
  replaceCard(accountId, boardId, card.id, () => null)
  if (deckOf(accountId).card === card.id) patch(accountId, { card: null })
  const change = {
    target: cardTarget(card.id),
    kind: 'deck.delete',
    op: 'delete' as const,
    label: t('deck:deck.labels.deleted', { title: card.title }),
    data: { boardId, stackId: card.stackId, cardId: card.id }
  }
  if (card.id < 0) return queueChange(accountId, change)
  try {
    await nowOrLater(
      accountId,
      serverReachable(accountId),
      () => deck(accountId).deleteCard(boardId, card.stackId, card.id),
      change
    )
  } catch (err) {
    failed(accountId, boardId, err)
  }
}

/** Says why a change to a card didn't go through, and reads the board again */
function failed(accountId: string, boardId: number, err: unknown): void {
  if (err instanceof Changed) showToast(t('deck:deck.notices.changedElsewhere'), 'error')
  else if (errorStatus(err) === 404) showToast(t('deck:deck.notices.cardGone'), 'error')
  else showToast(t('deck:deck.notices.failed', { error: errorText(err) }), 'error')
  void loadBoard(accountId, boardId)
}

// Sending what was changed offline

async function replayDeck(accountId: string, c: PendingChange): Promise<ReplayOutcome> {
  const api = deck(accountId)
  const boardId = (c.data as { boardId: number }).boardId
  try {
    if (c.kind === 'deck.card' && c.op === 'create') {
      const d = c.data as CardCreate
      let card = await api.createCard(d.boardId, d.stackId, d.order, {
        title: d.fields.title || t('deck:deck.untitled'),
        ...d.fields
      })
      if (d.fields.done || d.fields.archived)
        card = await api.updateCard(d.boardId, withFields(card, d.fields), !!d.fields.archived)
      // The card made has its own id now: the one it had here goes
      replaceCard(accountId, d.boardId, d.cardId, () => card)
      if (deckOf(accountId).card === d.cardId) patch(accountId, { card: card.id })
    } else if (c.kind === 'deck.card') await sendUpdate(accountId, c.data as CardUpdate)
    else if (c.kind === 'deck.move') {
      const d = c.data as CardMove
      await api.reorderCard(d.boardId, d.cardId, d.toStackId, d.index)
    } else if (c.kind === 'deck.delete') {
      const d = c.data as { boardId: number; stackId: number; cardId: number }
      await api.deleteCard(d.boardId, d.stackId, d.cardId)
    } else return { failed: t('notices:offline.cantSend') }
  } catch (err) {
    if (shouldRetry(err)) throw err
    if (err instanceof Changed)
      return { conflict: t('deck:deck.notices.changedWhileOffline', { fields: err.message }) }
    if (errorStatus(err) === 404)
      return c.kind === 'deck.delete' ? 'gone' : { conflict: t('deck:deck.notices.cardGone') }
    return { failed: errorText(err) }
  }
  reloadSoon(accountId, boardId)
  return 'done'
}

registerReplay('deck', replayDeck)
