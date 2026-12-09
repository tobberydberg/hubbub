// Nextcloud Deck: kanban boards of lists ("stacks") of cards, as its REST API (v1.0) gives them, in the
// shapes Hubbub keeps; where a card goes when it's dragged or moved by the keyboard; and how a change
// made to a card meets a change made to it elsewhere meanwhile. Deck's API has no If-Match, so a change
// is made field by field over the card as the server has it now: a field changed elsewhere since the
// card was read is not overwritten.
//
// Deck also shows each board as a read-only task list over CalDAV (its cards as to-dos), unless that's
// turned off in Deck's settings: those lists and their to-dos are recognized here too.

export interface DeckUser {
  uid: string
  name: string
  /** 0 a person, 1 a group, 7 a team */
  type: number
}

export interface DeckLabel {
  id: number
  title: string
  /** Without the # */
  color: string
}

export interface DeckPermissions {
  edit: boolean
  manage: boolean
  share: boolean
}

export interface DeckBoard {
  id: number
  title: string
  /** Without the # */
  color: string
  archived: boolean
  owner: DeckUser
  /** Shared with others, or with you by someone else */
  shared: boolean
  permissions: DeckPermissions
  labels: DeckLabel[]
  /** Everyone with access to it (to assign cards to) */
  users: DeckUser[]
  /** Changes with anything on the board */
  etag: string
  /** Shown in Calendar and Tasks (Deck's own setting for this board); undefined: as the setting for all */
  calendar?: boolean
  /** Whom it's shared with (Deck's ACL), as read; undefined in what was kept before this was read */
  shares?: DeckShare[]
}

/** Whom a board is shared with, and what they may do on it (one of Deck's ACL entries) */
export interface DeckShare {
  id: number
  /** 0 a person, 1 a group, 7 a team, 6 someone on another server */
  type: number
  who: DeckUser
  /** Change cards and lists */
  edit: boolean
  /** Share the board on */
  share: boolean
  /** Change the board itself: its name, lists, tags and whom it's shared with */
  manage: boolean
}

/** What a share allows, as changed */
export type ShareRights = Pick<DeckShare, 'edit' | 'share' | 'manage'>

export interface DeckCard {
  id: number
  stackId: number
  title: string
  /** Markdown */
  description: string
  /** "plain" or "text": kept as read */
  type: string
  /** Its owner's user id (Deck asks for it on every change) */
  owner: string
  order: number
  archived: boolean
  /** When it was marked done (ms), null when it isn't */
  done: number | null
  /** ms, null for none */
  due: number | null
  labels: DeckLabel[]
  assigned: DeckUser[]
  comments: number
  attachments: number
  /** Unix time */
  lastModified: number
}

export interface DeckStack {
  id: number
  boardId: number
  title: string
  order: number
  /**
   * Cards moved here are marked done (Deck's "done column"); undefined when the server's Deck doesn't
   * tell (one without a done list)
   */
  doneColumn?: boolean
  cards: DeckCard[]
}

export interface DeckComment {
  id: number
  message: string
  actorId: string
  actorName: string
  /** ms */
  at: number
}

/** What a card's editing changes, field by field */
export interface CardFields {
  title: string
  description: string
  due: number | null
  done: number | null
  archived: boolean
}

export const CARD_FIELDS: (keyof CardFields)[] = ['title', 'description', 'due', 'done', 'archived']

// From the API

type Raw = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)
const list = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : [])
/** A date as Deck writes it (ISO 8601), as ms; null for none or one that can't be read */
const date = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v) return null
  const at = Date.parse(v)
  return Number.isNaN(at) ? null : at
}

export function userFromApi(raw: unknown): DeckUser {
  const r = (raw ?? {}) as Raw
  const uid = str(r.uid ?? r.primaryKey)
  return { uid, name: str(r.displayname) || uid, type: num(r.type) }
}

export const labelFromApi = (r: Raw): DeckLabel => ({
  id: num(r.id),
  title: str(r.title),
  color: str(r.color).replace(/^#/, '') || '888888'
})

export function shareFromApi(r: Raw): DeckShare {
  const who = userFromApi(r.participant)
  return {
    id: num(r.id),
    type: num(r.type ?? who.type),
    who: { ...who, type: num(r.type ?? who.type) },
    edit: !!r.permissionEdit,
    share: !!r.permissionShare,
    manage: !!r.permissionManage
  }
}

/** Shares in the order they show: people, then groups, then teams, each by name */
export const sortShares = (shares: DeckShare[]): DeckShare[] =>
  [...shares].sort(
    (a, b) =>
      (a.type === 0 ? 0 : 1) - (b.type === 0 ? 0 : 1) ||
      a.type - b.type ||
      a.who.name.localeCompare(b.who.name)
  )

/** Whom a search result is, as a share: "type/uid", to leave out those it's shared with already */
export const shareKey = (type: number, uid: string): string => `${type}/${uid}`

export function boardFromApi(r: Raw): DeckBoard {
  const p = (r.permissions ?? {}) as Raw
  const settings = (r.settings && !Array.isArray(r.settings) ? r.settings : {}) as Raw
  const owner = userFromApi(r.owner)
  const users = list(r.users).map(userFromApi)
  return {
    id: num(r.id),
    title: str(r.title),
    color: str(r.color).replace(/^#/, '') || '0082c9',
    archived: !!r.archived,
    owner,
    shared: !!r.shared || list(r.acl).length > 0,
    permissions: {
      edit: !!p.PERMISSION_EDIT,
      manage: !!p.PERMISSION_MANAGE,
      share: !!p.PERMISSION_SHARE
    },
    labels: list(r.labels).map(labelFromApi),
    users: users.some((u) => u.uid === owner.uid) || !owner.uid ? users : [owner, ...users],
    etag: str(r.ETag),
    ...(typeof settings.calendar === 'boolean' ? { calendar: settings.calendar } : {}),
    ...(Array.isArray(r.acl) ? { shares: list(r.acl).map(shareFromApi) } : {})
  }
}

export function cardFromApi(r: Raw): DeckCard {
  return {
    id: num(r.id),
    stackId: num(r.stackId),
    title: str(r.title),
    description: str(r.description),
    type: str(r.type) || 'plain',
    owner: typeof r.owner === 'string' ? r.owner : userFromApi(r.owner).uid,
    order: num(r.order),
    archived: !!r.archived,
    done: date(r.done),
    due: date(r.duedate),
    labels: list(r.labels).map(labelFromApi),
    assigned: list(r.assignedUsers).map((a) => userFromApi(a.participant ?? a)),
    comments: num(r.commentsCount),
    attachments: num(r.attachmentCount),
    lastModified: num(r.lastModified)
  }
}

export function stackFromApi(r: Raw): DeckStack {
  return {
    id: num(r.id),
    boardId: num(r.boardId),
    title: str(r.title),
    order: num(r.order),
    ...('isDoneColumn' in r ? { doneColumn: !!r.isDoneColumn } : {}),
    cards: sortCards(list(r.cards).map(cardFromApi))
  }
}

export function commentFromApi(r: Raw): DeckComment {
  return {
    id: num(r.id),
    message: str(r.message),
    actorId: str(r.actorId),
    actorName: str(r.actorDisplayName) || str(r.actorId),
    at: date(r.creationDateTime) ?? 0
  }
}

/** A date for Deck (ISO 8601), null for none */
export const isoDate = (at: number | null): string | null => (at === null ? null : new Date(at).toISOString())

/**
 * What Deck's card update takes: the whole card, as changed (a field left out would be emptied). Whether
 * it's archived only when that changes: Deck refuses to archive a card again, also with other changes.
 */
export function cardBody(card: DeckCard, archiving = false): Record<string, unknown> {
  return {
    title: card.title,
    type: card.type,
    owner: card.owner,
    description: card.description,
    order: card.order,
    duedate: isoDate(card.due),
    done: isoDate(card.done),
    ...(archiving ? { archived: card.archived } : {})
  }
}

export const fieldsOf = (card: DeckCard): CardFields => ({
  title: card.title,
  description: card.description,
  due: card.due,
  done: card.done,
  archived: card.archived
})

// A board's tags

/** The colours Deck offers for tags (without the #) */
export const LABEL_COLORS = ['31CC7C', '317CCC', 'FF7A66', 'F1DB50', '7C31CC', 'CC317C', '3A3B3D', 'CACBCD']

/** A colour for a new tag: the first of Deck's the board doesn't use yet, else the next in turn */
export function nextLabelColor(labels: DeckLabel[]): string {
  const used = new Set(labels.map((l) => l.color.toUpperCase()))
  return LABEL_COLORS.find((c) => !used.has(c)) ?? LABEL_COLORS[labels.length % LABEL_COLORS.length]
}

/** A tag name that's free on the board (Deck refuses two the same), other than the tag itself */
export const labelTaken = (labels: DeckLabel[], title: string, except?: number): boolean =>
  labels.some((l) => l.id !== except && l.title.trim().toLowerCase() === title.trim().toLowerCase())

/** The cards with a tag as changed (renamed or recoloured), or without it (null: deleted) */
export function withLabel(stacks: DeckStack[], labelId: number, label: DeckLabel | null): DeckStack[] {
  return stacks.map((s) =>
    s.cards.some((c) => c.labels.some((l) => l.id === labelId))
      ? {
          ...s,
          cards: s.cards.map((c) =>
            c.labels.some((l) => l.id === labelId)
              ? {
                  ...c,
                  labels: label
                    ? c.labels.map((l) => (l.id === labelId ? label : l))
                    : c.labels.filter((l) => l.id !== labelId)
                }
              : c
          )
        }
      : s
  )
}

// Order

const byOrder = <T extends { order: number; id: number }>(a: T, b: T): number =>
  a.order - b.order || a.id - b.id

/** Cards in their order in a list */
export const sortCards = (cards: DeckCard[]): DeckCard[] => [...cards].sort(byOrder)

/** The lists of a board in their order */
export const sortStacks = (stacks: DeckStack[]): DeckStack[] => [...stacks].sort(byOrder)

/** Whether the server's Deck has a "done" list to set (it tells for each list whether it's the one) */
export const hasDoneList = (stacks: DeckStack[]): boolean => stacks.some((s) => s.doneColumn !== undefined)

/**
 * The lists after one moved to a place among them (`index`, as it ends up), numbered again from 0 as Deck
 * numbers them. A list that isn't there: unchanged.
 */
export function moveStack(stacks: DeckStack[], stackId: number, index: number): DeckStack[] {
  const ordered = sortStacks(stacks)
  const moving = ordered.find((s) => s.id === stackId)
  if (!moving) return stacks
  const rest = ordered.filter((s) => s.id !== stackId)
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, moving)
  return rest.map((s, i) => (s.order === i ? s : { ...s, order: i }))
}

/** Where a list goes by the keyboard, left or right of where it is: its place, or null at the end */
export function stackKeyMove(stacks: DeckStack[], stackId: number, way: 'left' | 'right'): number | null {
  const at = sortStacks(stacks).findIndex((s) => s.id === stackId)
  if (at < 0) return null
  const to = at + (way === 'left' ? -1 : 1)
  return to >= 0 && to < stacks.length ? to : null
}

/** Boards by name; archived ones only when asked for */
export const shownBoards = (boards: DeckBoard[], archived: boolean): DeckBoard[] =>
  boards.filter((b) => b.archived === archived).sort((a, b) => a.title.localeCompare(b.title))

/** Where a card is: its list and its place there */
export function cardPlace(stacks: DeckStack[], cardId: number): { stackId: number; index: number } | null {
  for (const s of stacks) {
    const index = s.cards.findIndex((c) => c.id === cardId)
    if (index >= 0) return { stackId: s.id, index }
  }
  return null
}

export const findCard = (stacks: DeckStack[], cardId: number): DeckCard | undefined =>
  stacks.flatMap((s) => s.cards).find((c) => c.id === cardId)

/**
 * The lists after a card moved to `index` in a list (another, or its own), numbered again from 0 in each
 * list changed, as Deck numbers them. A list or card that isn't there: unchanged.
 */
export function moveCard(stacks: DeckStack[], cardId: number, toStackId: number, index: number): DeckStack[] {
  const card = findCard(stacks, cardId)
  if (!card || !stacks.some((s) => s.id === toStackId)) return stacks
  const renumber = (cards: DeckCard[]): DeckCard[] =>
    cards.map((c, i) => (c.order === i ? c : { ...c, order: i }))
  return stacks.map((s) => {
    const rest = s.cards.filter((c) => c.id !== cardId)
    if (s.id !== toStackId) return rest.length === s.cards.length ? s : { ...s, cards: renumber(rest) }
    const at = Math.max(0, Math.min(index, rest.length))
    rest.splice(at, 0, { ...card, stackId: toStackId })
    return { ...s, cards: renumber(rest) }
  })
}

/**
 * Where a card goes by the keyboard: up or down in its list, or to the list beside it (at the same
 * height, or last when that list is shorter). null when it can't go further that way.
 */
export function keyMove(
  stacks: DeckStack[],
  cardId: number,
  way: 'up' | 'down' | 'left' | 'right'
): { stackId: number; index: number } | null {
  const ordered = sortStacks(stacks)
  const at = cardPlace(ordered, cardId)
  if (!at) return null
  const s = ordered.findIndex((x) => x.id === at.stackId)
  if (way === 'up') return at.index > 0 ? { stackId: at.stackId, index: at.index - 1 } : null
  if (way === 'down')
    return at.index < ordered[s].cards.length - 1 ? { stackId: at.stackId, index: at.index + 1 } : null
  const next = ordered[s + (way === 'left' ? -1 : 1)]
  if (!next) return null
  return { stackId: next.id, index: Math.min(at.index, next.cards.length) }
}

/**
 * Where a card dropped before another goes (`beforeId`), or at the end of the list (none). Its place
 * counts without itself, as Deck counts it.
 */
export function dropIndex(stack: DeckStack, cardId: number, beforeId: number | null): number {
  const rest = stack.cards.filter((c) => c.id !== cardId)
  if (beforeId === null) return rest.length
  const i = rest.findIndex((c) => c.id === beforeId)
  return i >= 0 ? i : rest.length
}

// Changes made elsewhere meanwhile

const same = (a: unknown, b: unknown): boolean => a === b

/**
 * A change to a card's fields (`mine`, made to the card as it was read: `base`) over the card as the
 * server has it now: the fields to write. A field changed both here and elsewhere, differently, is a
 * conflict (not written: none are); one changed only elsewhere stays as it is there.
 */
export function mergeCardChange(
  base: CardFields,
  mine: Partial<CardFields>,
  server: CardFields
): { fields: CardFields } | { conflict: (keyof CardFields)[] } {
  const conflict = CARD_FIELDS.filter(
    (k) =>
      k in mine &&
      !same(server[k], base[k]) &&
      !same(server[k], mine[k]) &&
      !(k === 'done' && !!server[k] === !!mine[k])
  )
  if (conflict.length) return { conflict }
  return { fields: { ...server, ...mine } }
}

/** Only the fields that differ from the card as it is */
export function changedFields(card: CardFields, change: Partial<CardFields>): Partial<CardFields> {
  const out: Partial<CardFields> = {}
  for (const k of CARD_FIELDS)
    if (k in change && !same(change[k], card[k])) Object.assign(out, { [k]: change[k] })
  return out
}

/** A card with fields changed */
export const withFields = (card: DeckCard, fields: Partial<CardFields>): DeckCard => ({ ...card, ...fields })

// Changes waiting (made offline), as they show

/** A change to a card kept to send: made, changed, moved or deleted */
export type DeckChange =
  | { kind: 'deck.card'; op: 'create'; data: CardCreate }
  | { kind: 'deck.card'; op: 'update'; data: CardUpdate }
  | { kind: 'deck.move'; op: 'move'; data: CardMove }
  | { kind: 'deck.delete'; op: 'delete'; data: { boardId: number; stackId: number; cardId: number } }

export interface CardCreate {
  boardId: number
  stackId: number
  /** Its id until it's made: below 0 */
  cardId: number
  order: number
  owner: string
  fields: Partial<CardFields>
}

export interface CardUpdate {
  boardId: number
  stackId: number
  cardId: number
  /** The card as it was read, which the change was made to */
  base: CardFields
  fields: Partial<CardFields>
}

export interface CardMove {
  boardId: number
  cardId: number
  /** The list it was in, where Deck finds it */
  fromStackId: number
  toStackId: number
  index: number
}

/** The board's lists as the changes waiting make them */
export function withPendingCards(stacks: DeckStack[], boardId: number, changes: DeckChange[]): DeckStack[] {
  let out = stacks
  for (const c of changes) {
    if (c.data.boardId !== boardId) continue
    if (c.kind === 'deck.card' && c.op === 'create') {
      const d = c.data
      if (findCard(out, d.cardId) || !out.some((s) => s.id === d.stackId)) continue
      const card: DeckCard = {
        id: d.cardId,
        stackId: d.stackId,
        title: '',
        description: '',
        type: 'plain',
        owner: d.owner,
        order: d.order,
        archived: false,
        done: null,
        due: null,
        labels: [],
        assigned: [],
        comments: 0,
        attachments: 0,
        lastModified: 0,
        ...d.fields
      }
      out = out.map((s) => (s.id === d.stackId ? { ...s, cards: [...s.cards, card] } : s))
      out = moveCard(out, card.id, d.stackId, d.order)
    } else if (c.kind === 'deck.card') {
      const d = c.data
      out = out.map((s) => ({
        ...s,
        cards: s.cards.map((x) => (x.id === d.cardId ? withFields(x, d.fields) : x))
      }))
    } else if (c.kind === 'deck.move') out = moveCard(out, c.data.cardId, c.data.toStackId, c.data.index)
    else out = out.map((s) => ({ ...s, cards: s.cards.filter((x) => x.id !== c.data.cardId) }))
  }
  return out
}

// Deck's boards in Calendar and Tasks (over CalDAV)

/** The board a task list is, when it's one of Deck's: its id */
export function deckBoardOfList(href: string): number | null {
  const m = /\/app-generated--deck--board-(\d+)\/?$/.exec(href)
  return m ? Number(m[1]) : null
}

/** A to-do in one of Deck's lists: its board, its card and the list the card is in (else null) */
export function deckTask(task: {
  uid: string
  listHref: string
  parentUid?: string
}): { boardId: number; cardId: number; stackId: number } | null {
  const boardId = deckBoardOfList(task.listHref)
  const cardId = deckCardOfUid(task.uid)
  const stackId = Number(/^deck-stack-(\d+)$/.exec(task.parentUid ?? '')?.[1])
  return boardId !== null && cardId !== null && stackId ? { boardId, cardId, stackId } : null
}

/** The card a to-do from Deck is: its id (a list's own to-do, "List : …", is none) */
export function deckCardOfUid(uid: string): number | null {
  const m = /^deck-card-(\d+)$/.exec(uid)
  return m ? Number(m[1]) : null
}
