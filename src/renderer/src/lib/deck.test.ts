import { describe, expect, it } from 'vitest'
import {
  boardFromApi,
  cardBody,
  cardFromApi,
  cardPlace,
  changedFields,
  commentFromApi,
  deckBoardOfList,
  deckCardOfUid,
  deckTask,
  dropIndex,
  fieldsOf,
  findCard,
  isoDate,
  hasDoneList,
  keyMove,
  labelTaken,
  LABEL_COLORS,
  nextLabelColor,
  withLabel,
  mergeCardChange,
  moveCard,
  moveStack,
  shareFromApi,
  shareKey,
  shownBoards,
  sortShares,
  sortStacks,
  stackFromApi,
  stackKeyMove,
  userFromApi,
  withPendingCards,
  type CardFields,
  type DeckBoard,
  type DeckCard,
  type DeckChange,
  type DeckStack
} from './deck'

// Deck's boards, lists and cards as its API gives them; where a card goes when it's dragged or moved by
// the keyboard; how a change to a card meets a change made elsewhere; and Deck's boards in Tasks.

const card = (id: number, stackId: number, order: number, more: Partial<DeckCard> = {}): DeckCard => ({
  id,
  stackId,
  title: `Card ${id}`,
  description: '',
  type: 'plain',
  owner: 'alice',
  order,
  archived: false,
  done: null,
  due: null,
  labels: [],
  assigned: [],
  comments: 0,
  attachments: 0,
  lastModified: 1,
  ...more
})

const stack = (id: number, order: number, cards: DeckCard[], more: Partial<DeckStack> = {}): DeckStack => ({
  id,
  boardId: 1,
  title: `List ${id}`,
  order,
  cards,
  ...more
})

/** Three lists: 10 [1, 2, 3], 20 [4], 30 [] */
const board = (): DeckStack[] => [
  stack(10, 0, [card(1, 10, 0), card(2, 10, 1), card(3, 10, 2)]),
  stack(20, 1, [card(4, 20, 0)]),
  stack(30, 2, [])
]

const ids = (stacks: DeckStack[]): Record<number, number[]> =>
  Object.fromEntries(stacks.map((s) => [s.id, s.cards.map((c) => c.id)]))

describe('reading Deck’s API', () => {
  it('reads a board with its permissions, labels, people and calendar setting', () => {
    const b = boardFromApi({
      id: 7,
      title: 'Plans',
      color: '#0082c9',
      archived: false,
      owner: { primaryKey: 'alice', uid: 'alice', displayname: 'Alice', type: 0 },
      acl: [
        {
          id: 1,
          type: 1,
          participant: { primaryKey: 'sales', uid: 'sales', displayname: 'Sales team', type: 1 },
          permissionEdit: true,
          permissionShare: false,
          permissionManage: false
        }
      ],
      shared: 0,
      permissions: {
        PERMISSION_READ: true,
        PERMISSION_EDIT: true,
        PERMISSION_MANAGE: false,
        PERMISSION_SHARE: true
      },
      labels: [{ id: 3, title: 'Later', color: 'F1DB50' }],
      users: [{ uid: 'bob', displayname: 'Bob', type: 0 }],
      settings: { calendar: false, 'notify-due': 'assigned' },
      ETag: 'e1'
    })
    expect(b).toEqual({
      id: 7,
      title: 'Plans',
      color: '0082c9',
      archived: false,
      owner: { uid: 'alice', name: 'Alice', type: 0 },
      shared: true,
      permissions: { edit: true, manage: false, share: true },
      labels: [{ id: 3, title: 'Later', color: 'F1DB50' }],
      // The owner is among the people to assign to
      users: [
        { uid: 'alice', name: 'Alice', type: 0 },
        { uid: 'bob', name: 'Bob', type: 0 }
      ],
      etag: 'e1',
      calendar: false,
      shares: [
        {
          id: 1,
          type: 1,
          who: { uid: 'sales', name: 'Sales team', type: 1 },
          edit: true,
          share: false,
          manage: false
        }
      ]
    })
  })

  it('reads what a board leaves out, as Deck’s list of boards does', () => {
    const b = boardFromApi({ id: '2', owner: null, settings: [], users: null })
    expect(b.color).toBe('0082c9')
    expect(b.users).toEqual([])
    expect(b.calendar).toBeUndefined()
    expect(b.shared).toBe(false)
    // Not read: not "shared with no one"
    expect(b.shares).toBeUndefined()
    expect(b.permissions).toEqual({ edit: false, manage: false, share: false })
    // The owner already among the people
    const c = boardFromApi({ id: 3, owner: { uid: 'a' }, users: [{ uid: 'a' }] })
    expect(c.users).toEqual([{ uid: 'a', name: 'a', type: 0 }])
  })

  it('reads whom a board is shared with: people first, then groups and teams, each by name', () => {
    const shares = sortShares(
      [
        { id: 1, type: 7, participant: { uid: 'circle1', displayname: 'Design' } },
        { id: 2, type: 0, participant: { uid: 'carol', displayname: 'Carol' }, permissionManage: true },
        { id: 3, type: 1, participant: { uid: 'sales', displayname: 'Sales' } },
        { id: 4, type: 0, participant: { primaryKey: 'bob', displayname: 'Bob' }, permissionEdit: 1 }
      ].map(shareFromApi)
    )
    expect(shares.map((s) => s.who.name)).toEqual(['Bob', 'Carol', 'Sales', 'Design'])
    expect(shares[0]).toEqual({
      id: 4,
      type: 0,
      who: { uid: 'bob', name: 'Bob', type: 0 },
      edit: true,
      share: false,
      manage: false
    })
    expect(shares[1].manage).toBe(true)
    expect(shareKey(shares[2].type, shares[2].who.uid)).toBe('1/sales')
  })

  it('reads a list with its cards in their order, and Deck’s done list', () => {
    const s = stackFromApi({
      id: 5,
      boardId: 1,
      title: 'Doing',
      order: 1,
      isDoneColumn: true,
      cards: [
        { id: 9, stackId: 5, title: 'b', order: 1 },
        { id: 8, stackId: 5, title: 'a', order: 0 }
      ]
    })
    expect(s.doneColumn).toBe(true)
    expect(s.cards.map((c) => c.id)).toEqual([8, 9])
    expect(stackFromApi({ id: 6, title: 'x' }).cards).toEqual([])
    expect(stackFromApi({ id: 6 }).doneColumn).toBeUndefined()
  })

  it('reads a card with its dates, tags, people and counts', () => {
    const c = cardFromApi({
      id: 6,
      stackId: 5,
      title: 'Write',
      description: 'hi',
      type: 'text',
      owner: { primaryKey: 'alice', uid: 'alice', displayname: 'Alice' },
      order: 2,
      archived: false,
      done: '2026-12-09T10:00:00+00:00',
      duedate: '2026-12-20T10:00:00+00:00',
      labels: [{ id: 1, title: 'Finished', color: '31CC7C' }],
      assignedUsers: [{ id: 1, participant: { uid: 'bob', displayname: 'Bob', type: 0 }, type: 0 }],
      commentsCount: 2,
      attachmentCount: 1,
      lastModified: 99
    })
    expect(c).toMatchObject({
      id: 6,
      owner: 'alice',
      type: 'text',
      done: Date.parse('2026-12-09T10:00:00Z'),
      due: Date.parse('2026-12-20T10:00:00Z'),
      labels: [{ id: 1, title: 'Finished', color: '31CC7C' }],
      assigned: [{ uid: 'bob', name: 'Bob', type: 0 }],
      comments: 2,
      attachments: 1,
      lastModified: 99
    })
    const bare = cardFromApi({ id: 1, owner: 'bob', duedate: 'not a date', labels: [{ id: 2 }] })
    expect(bare).toMatchObject({ owner: 'bob', type: 'plain', due: null, done: null, title: '' })
    expect(bare.labels[0].color).toBe('888888')
  })

  it('reads a person, a comment and a missing one', () => {
    expect(userFromApi(undefined)).toEqual({ uid: '', name: '', type: 0 })
    expect(userFromApi({ primaryKey: 'team', type: 7 })).toEqual({ uid: 'team', name: 'team', type: 7 })
    expect(
      commentFromApi({
        id: 4,
        message: 'Hello',
        actorId: 'bob',
        actorDisplayName: 'Bob',
        creationDateTime: '2026-12-09T19:14:14+00:00'
      })
    ).toEqual({
      id: 4,
      message: 'Hello',
      actorId: 'bob',
      actorName: 'Bob',
      at: Date.parse('2026-12-09T19:14:14Z')
    })
    expect(commentFromApi({ id: 5, actorId: 'x' })).toMatchObject({ actorName: 'x', at: 0 })
  })
})

describe('writing a card', () => {
  it('sends the whole card, with dates as ISO 8601, and archived only when that changes', () => {
    const c = card(1, 10, 0, { due: Date.parse('2026-12-20T10:00:00Z'), done: null, archived: true })
    expect(cardBody(c)).toEqual({
      title: 'Card 1',
      type: 'plain',
      owner: 'alice',
      description: '',
      order: 0,
      duedate: '2026-12-20T10:00:00.000Z',
      done: null
    })
    expect(cardBody(c, true)).toMatchObject({ archived: true })
    expect(isoDate(null)).toBeNull()
  })

  it('changes only the fields that differ', () => {
    const f = fieldsOf(card(1, 10, 0))
    expect(changedFields(f, { title: 'Card 1', description: 'new' })).toEqual({ description: 'new' })
    expect(changedFields(f, { due: null, archived: false })).toEqual({})
  })
})

describe('a change made to a card meets one made elsewhere', () => {
  const base: CardFields = { title: 'A', description: 'd', due: null, done: null, archived: false }

  it('keeps what was changed elsewhere in other fields', () => {
    const server = { ...base, description: 'changed there' }
    expect(mergeCardChange(base, { title: 'B' }, server)).toEqual({ fields: { ...server, title: 'B' } })
  })

  it('is a conflict when the same field was changed elsewhere, differently', () => {
    expect(mergeCardChange(base, { title: 'B', due: 5 }, { ...base, title: 'C', due: 5 })).toEqual({
      conflict: ['title']
    })
  })

  it('is no conflict when both made the same change', () => {
    expect(mergeCardChange(base, { title: 'B' }, { ...base, title: 'B' })).toEqual({
      fields: { ...base, title: 'B' }
    })
  })

  it('takes done at another time as the same change', () => {
    expect(mergeCardChange(base, { done: 100 }, { ...base, done: 200 })).toEqual({
      fields: { ...base, done: 100 }
    })
    expect(mergeCardChange({ ...base, done: 1 }, { done: null }, { ...base, done: 200 })).toEqual({
      conflict: ['done']
    })
  })
})

describe('moving lists', () => {
  const list = (id: number, order: number): DeckStack => ({
    id,
    boardId: 1,
    title: `L${id}`,
    order,
    cards: []
  })
  const stacks = [list(3, 2), list(1, 0), list(2, 1)]
  const titles = (s: DeckStack[]) => sortStacks(s).map((x) => `${x.title}@${x.order}`)

  it('moves a list to the place it ends up, numbering them all again', () => {
    expect(titles(moveStack(stacks, 3, 0))).toEqual(['L3@0', 'L1@1', 'L2@2'])
    expect(titles(moveStack(stacks, 1, 2))).toEqual(['L2@0', 'L3@1', 'L1@2'])
    expect(titles(moveStack(stacks, 1, 99))).toEqual(['L2@0', 'L3@1', 'L1@2'])
    expect(moveStack(stacks, 7, 0)).toBe(stacks)
  })

  it('moves a list left or right by the keyboard, not past the ends', () => {
    expect(stackKeyMove(stacks, 2, 'left')).toBe(0)
    expect(stackKeyMove(stacks, 2, 'right')).toBe(2)
    expect(stackKeyMove(stacks, 1, 'left')).toBeNull()
    expect(stackKeyMove(stacks, 3, 'right')).toBeNull()
    expect(stackKeyMove(stacks, 9, 'left')).toBeNull()
  })

  it('knows whether the server’s Deck has a done list to set', () => {
    expect(hasDoneList([stackFromApi({ id: 1, isDoneColumn: false })])).toBe(true)
    expect(hasDoneList([stackFromApi({ id: 1 })])).toBe(false)
  })
})

describe('a board’s tags', () => {
  const later = { id: 5, title: 'Later', color: 'F1DB50' }
  it('picks a colour Deck offers that the board doesn’t use yet, else the next in turn', () => {
    expect(nextLabelColor([])).toBe('31CC7C')
    expect(nextLabelColor([{ id: 1, title: 'a', color: '31cc7c' }])).toBe('317CCC')
    const all = LABEL_COLORS.map((color, id) => ({ id, title: `t${id}`, color }))
    expect(nextLabelColor(all)).toBe(LABEL_COLORS[0])
  })

  it('knows a name taken on the board, whatever its case, but not by the tag itself', () => {
    expect(labelTaken([later], ' later ')).toBe(true)
    expect(labelTaken([later], 'Later', 5)).toBe(false)
    expect(labelTaken([later], 'Soon')).toBe(false)
  })

  it('changes a tag on the cards that have it, or takes it off them', () => {
    const stacks: DeckStack[] = [
      { id: 1, boardId: 1, title: 'A', order: 0, cards: [card(1, 1, 0, { labels: [later] }), card(2, 1, 1)] },
      { id: 2, boardId: 1, title: 'B', order: 1, cards: [card(3, 2, 0)] }
    ]
    const renamed = withLabel(stacks, 5, { ...later, title: 'Someday' })
    expect(renamed[0].cards[0].labels).toEqual([{ id: 5, title: 'Someday', color: 'F1DB50' }])
    // What doesn't have it stays as it was
    expect(renamed[0].cards[1]).toBe(stacks[0].cards[1])
    expect(renamed[1]).toBe(stacks[1])
    expect(withLabel(stacks, 5, null)[0].cards[0].labels).toEqual([])
  })
})

describe('moving cards', () => {
  it('moves a card within its list, numbering the list again', () => {
    const b = board()
    const next = moveCard(b, 1, 10, 2)
    expect(ids(next)[10]).toEqual([2, 3, 1])
    expect(next[0].cards.map((c) => c.order)).toEqual([0, 1, 2])
    // The lists it didn't change are the same
    expect(next[1]).toBe(b[1])
  })

  it('moves a card to another list, at a place or last', () => {
    const next = moveCard(board(), 2, 20, 0)
    expect(ids(next)).toEqual({ 10: [1, 3], 20: [2, 4], 30: [] })
    expect(findCard(next, 2)?.stackId).toBe(20)
    expect(ids(moveCard(board(), 2, 30, 99))[30]).toEqual([2])
    expect(ids(moveCard(board(), 2, 20, -3))[20]).toEqual([2, 4])
  })

  it('leaves the board as it is for a card or list that isn’t there', () => {
    const b = board()
    expect(moveCard(b, 99, 10, 0)).toBe(b)
    expect(moveCard(b, 1, 99, 0)).toBe(b)
  })

  it('finds where a card is', () => {
    expect(cardPlace(board(), 3)).toEqual({ stackId: 10, index: 2 })
    expect(cardPlace(board(), 99)).toBeNull()
  })

  it('places a dropped card before the one it’s dropped on, or last', () => {
    const [s10, s20] = board()
    expect(dropIndex(s10, 3, 1)).toBe(0)
    // Its own place doesn't count
    expect(dropIndex(s10, 1, 3)).toBe(1)
    expect(dropIndex(s10, 1, null)).toBe(2)
    expect(dropIndex(s20, 1, null)).toBe(1)
    expect(dropIndex(s20, 1, 77)).toBe(1)
  })

  it('moves by the keyboard: up and down in the list, left and right to the list beside', () => {
    const b = board()
    expect(keyMove(b, 2, 'up')).toEqual({ stackId: 10, index: 0 })
    expect(keyMove(b, 1, 'up')).toBeNull()
    expect(keyMove(b, 2, 'down')).toEqual({ stackId: 10, index: 2 })
    expect(keyMove(b, 3, 'down')).toBeNull()
    // At the same height, or last in a shorter list
    expect(keyMove(b, 3, 'right')).toEqual({ stackId: 20, index: 1 })
    expect(keyMove(b, 4, 'left')).toEqual({ stackId: 10, index: 0 })
    expect(keyMove(b, 1, 'left')).toBeNull()
    expect(keyMove(b, 4, 'right')).toEqual({ stackId: 30, index: 0 })
    expect(keyMove(b, 99, 'right')).toBeNull()
  })

  it('goes by the lists’ order, not as they came', () => {
    const b = [stack(30, 2, []), stack(10, 0, [card(1, 10, 0)]), stack(20, 1, [])]
    expect(sortStacks(b).map((s) => s.id)).toEqual([10, 20, 30])
    expect(keyMove(b, 1, 'right')).toEqual({ stackId: 20, index: 0 })
  })
})

describe('changes made offline, as they show', () => {
  it('shows a card made offline in its place, with the changes made to it', () => {
    const changes: DeckChange[] = [
      {
        kind: 'deck.card',
        op: 'create',
        data: { boardId: 1, stackId: 20, cardId: -5, order: 0, owner: 'alice', fields: { title: 'New' } }
      },
      {
        kind: 'deck.card',
        op: 'update',
        data: {
          boardId: 1,
          stackId: 10,
          cardId: 1,
          base: fieldsOf(card(1, 10, 0)),
          fields: { title: 'Renamed' }
        }
      },
      {
        kind: 'deck.move',
        op: 'move',
        data: { boardId: 1, cardId: 3, fromStackId: 10, toStackId: 30, index: 0 }
      },
      { kind: 'deck.delete', op: 'delete', data: { boardId: 1, stackId: 10, cardId: 2 } },
      // Another board's
      { kind: 'deck.delete', op: 'delete', data: { boardId: 2, stackId: 10, cardId: 1 } }
    ]
    const shown = withPendingCards(board(), 1, changes)
    expect(ids(shown)).toEqual({ 10: [1], 20: [-5, 4], 30: [3] })
    expect(findCard(shown, -5)).toMatchObject({ title: 'New', owner: 'alice', stackId: 20 })
    expect(findCard(shown, 1)?.title).toBe('Renamed')
    // Shown again (as kept on this computer), it's not there twice
    expect(ids(withPendingCards(shown, 1, changes))).toEqual(ids(shown))
  })

  it('leaves out a card made in a list that’s gone', () => {
    const changes: DeckChange[] = [
      {
        kind: 'deck.card',
        op: 'create',
        data: { boardId: 1, stackId: 99, cardId: -1, order: 0, owner: 'a', fields: {} }
      }
    ]
    expect(ids(withPendingCards(board(), 1, changes))).toEqual(ids(board()))
  })
})

describe('boards in the sidebar', () => {
  const b = (id: number, title: string, archived = false): DeckBoard =>
    ({ ...boardFromApi({ id, title }), archived }) as DeckBoard
  it('shows your boards by name, or the archived ones', () => {
    const all = [b(1, 'Zoo'), b(2, 'Apples'), b(3, 'Old', true)]
    expect(shownBoards(all, false).map((x) => x.id)).toEqual([2, 1])
    expect(shownBoards(all, true).map((x) => x.id)).toEqual([3])
  })
})

describe('Deck’s boards in Tasks', () => {
  it('knows a board’s task list and its cards', () => {
    expect(deckBoardOfList('/remote.php/dav/calendars/alice/app-generated--deck--board-12/')).toBe(12)
    expect(deckBoardOfList('/remote.php/dav/calendars/alice/personal/')).toBeNull()
    expect(deckCardOfUid('deck-card-7')).toBe(7)
    expect(deckCardOfUid('deck-stack-7')).toBeNull()
    expect(
      deckTask({
        uid: 'deck-card-7',
        listHref: '/remote.php/dav/calendars/alice/app-generated--deck--board-12/',
        parentUid: 'deck-stack-3'
      })
    ).toEqual({ boardId: 12, cardId: 7, stackId: 3 })
    // A list's own to-do, and a task of your own
    expect(
      deckTask({
        uid: 'deck-stack-3',
        listHref: '/remote.php/dav/calendars/alice/app-generated--deck--board-12/'
      })
    ).toBeNull()
    expect(deckTask({ uid: 'x', listHref: '/remote.php/dav/calendars/alice/personal/' })).toBeNull()
  })
})
