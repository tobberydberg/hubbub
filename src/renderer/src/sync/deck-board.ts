import { t } from '@renderer/i18n'
import { deck } from '@renderer/api/deck'
import {
  labelTaken,
  moveStack,
  withLabel,
  type DeckBoard,
  type DeckLabel,
  type DeckShare,
  type DeckStack,
  type ShareRights
} from '@renderer/lib/deck'
import { setApp, showToast } from '@renderer/store/app'
import { deckOf, keep, loadBoard, online, patch, type BoardDialog } from './deck'

// A board's own settings in Deck, besides its name and colour (see deck.ts): whom it's shared with and
// what they may do, its tags, the order of its lists and which is its "done" list. They need the
// connection, as on the web; only those who may manage the board change them (Deck refuses the others).

/**
 * Opens one of a board's dialogs (null: closes it). The board is read for it: Deck's list of boards has
 * whom each is shared with, but not its tags.
 */
export function openBoardDialog(accountId: string, dialog: BoardDialog | null): void {
  patch(accountId, { dialog })
  if (dialog) void loadBoard(accountId, dialog.boardId)
}

/** Puts a board as changed in place of the one before */
function changeBoard(accountId: string, boardId: number, fn: (b: DeckBoard) => DeckBoard): void {
  patch(accountId, (a) => ({ boards: a.boards.map((b) => (b.id === boardId ? fn(b) : b)) }))
  keep(accountId)
}

// A board shared with you is in its own list of shares too (you, or a group or team of yours)
const withShares = (b: DeckBoard, shares: DeckShare[]): DeckBoard => ({
  ...b,
  shares,
  shared: shares.length > 0
})

/**
 * Shares a board with a person (0), a group (1) or a team (7), to see it only at first (as Deck on the
 * web does); whether it was. Read again after: the people on it (to assign cards to) changed.
 */
export async function shareBoard(
  accountId: string,
  board: DeckBoard,
  type: number,
  uid: string
): Promise<boolean> {
  const share = await online(accountId, () =>
    deck(accountId).addShare(board.id, type, uid, { edit: false, share: false, manage: false })
  )
  if (!share) return false
  changeBoard(accountId, board.id, (b) =>
    withShares(b, [...(b.shares ?? []).filter((s) => s.id !== share.id), share])
  )
  void loadBoard(accountId, board.id)
  return true
}

/** Changes what someone the board is shared with may do on it */
export async function changeShare(
  accountId: string,
  board: DeckBoard,
  share: DeckShare,
  rights: ShareRights
): Promise<boolean> {
  // Shown at once; as it was when Deck refuses
  const before = deckOf(accountId).boards.find((b) => b.id === board.id)?.shares ?? []
  const set = (shares: DeckShare[]): void => changeBoard(accountId, board.id, (b) => withShares(b, shares))
  set(before.map((s) => (s.id === share.id ? { ...s, ...rights } : s)))
  const next = await online(accountId, () => deck(accountId).updateShare(board.id, share.id, rights))
  if (!next) {
    set(before)
    return false
  }
  set(
    (deckOf(accountId).boards.find((b) => b.id === board.id)?.shares ?? []).map((s) =>
      s.id === share.id ? { ...s, edit: next.edit, share: next.share, manage: next.manage } : s
    )
  )
  return true
}

/** Asks, then stops sharing a board with someone (their cards are no longer assigned to them) */
export function unshareBoard(accountId: string, board: DeckBoard, share: DeckShare): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck2.sharing.removeTitle', { name: share.who.name }),
      body:
        share.type === 0
          ? t('deck:deck2.sharing.removeBodyPerson', { name: share.who.name, board: board.title })
          : t('deck:deck2.sharing.removeBodyGroup', { name: share.who.name, board: board.title }),
      confirmLabel: t('deck:deck2.sharing.remove'),
      danger: true,
      onConfirm: async () => {
        if ((await online(accountId, () => deck(accountId).removeShare(board.id, share.id))) === null) return
        changeBoard(accountId, board.id, (b) =>
          withShares(
            b,
            (b.shares ?? []).filter((s) => s.id !== share.id)
          )
        )
        void loadBoard(accountId, board.id)
      }
    }
  })
}

// Tags (Deck's labels)

/** The board's tags and its cards' tags, with one changed (renamed or recoloured) or gone (null) */
function changeLabel(accountId: string, boardId: number, labelId: number, label: DeckLabel | null): void {
  patch(accountId, (a) => ({
    boards: a.boards.map((b) =>
      b.id === boardId
        ? {
            ...b,
            labels: label
              ? b.labels.map((l) => (l.id === labelId ? label : l))
              : b.labels.filter((l) => l.id !== labelId)
          }
        : b
    ),
    stacks: a.stacks[boardId]
      ? { ...a.stacks, [boardId]: withLabel(a.stacks[boardId], labelId, label) }
      : a.stacks,
    ...(a.archived[boardId]
      ? { archived: { ...a.archived, [boardId]: withLabel(a.archived[boardId], labelId, label) } }
      : {})
  }))
  keep(accountId)
  keep(accountId, boardId)
}

const boardNow = (accountId: string, boardId: number): DeckBoard | undefined =>
  deckOf(accountId).boards.find((b) => b.id === boardId)

/** Makes a tag on a board (the colour without the #); the tag, or null */
export async function createTag(
  accountId: string,
  boardId: number,
  title: string,
  color: string
): Promise<DeckLabel | null> {
  const name = title.trim()
  if (!name) return null
  if (labelTaken(boardNow(accountId, boardId)?.labels ?? [], name)) {
    showToast(t('deck:deck2.tags.taken', { name }), 'error')
    return null
  }
  const label = await online(accountId, () => deck(accountId).createLabel(boardId, name, color))
  if (!label) return null
  patch(accountId, (a) => ({
    boards: a.boards.map((b) => (b.id === boardId ? { ...b, labels: [...b.labels, label] } : b))
  }))
  keep(accountId)
  return label
}

/** Renames or recolours a tag, on the board and on every card that has it; whether it was */
export async function updateTag(
  accountId: string,
  boardId: number,
  label: DeckLabel,
  change: { title?: string; color?: string }
): Promise<boolean> {
  const next = { ...label, ...change, title: (change.title ?? label.title).trim() }
  if (!next.title || (next.title === label.title && next.color === label.color)) return false
  if (labelTaken(boardNow(accountId, boardId)?.labels ?? [], next.title, label.id)) {
    showToast(t('deck:deck2.tags.taken', { name: next.title }), 'error')
    return false
  }
  // Shown at once; as it was when Deck refuses
  changeLabel(accountId, boardId, label.id, next)
  const saved = await online(accountId, () => deck(accountId).updateLabel(boardId, next))
  if (!saved) {
    changeLabel(accountId, boardId, label.id, label)
    return false
  }
  return true
}

/** Asks, then deletes a tag: it comes off every card that has it */
export function deleteTag(accountId: string, boardId: number, label: DeckLabel): void {
  const stacks = [
    ...(deckOf(accountId).stacks[boardId] ?? []),
    ...(deckOf(accountId).archived[boardId] ?? [])
  ]
  const cards = stacks.flatMap((s) => s.cards).filter((c) => c.labels.some((l) => l.id === label.id)).length
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck2.tags.deleteTitle', { name: label.title }),
      body: cards ? t('deck:deck2.tags.deleteBodyCards', { count: cards }) : t('deck:deck2.tags.deleteBody'),
      confirmLabel: t('deck:deck2.tags.delete'),
      danger: true,
      onConfirm: async () => {
        if ((await online(accountId, () => deck(accountId).deleteLabel(boardId, label.id))) === null) return
        changeLabel(accountId, boardId, label.id, null)
      }
    }
  })
}

// Lists: their order, and the "done" list

const setStacks = (accountId: string, boardId: number, stacks: DeckStack[]): void => {
  patch(accountId, (a) => ({ stacks: { ...a.stacks, [boardId]: stacks } }))
  keep(accountId, boardId)
}

/** Moves a list to a place among the board's lists (as it ends up); whether it moved */
export async function moveStackTo(
  accountId: string,
  boardId: number,
  stackId: number,
  index: number
): Promise<boolean> {
  const before = deckOf(accountId).stacks[boardId] ?? []
  const after = moveStack(before, stackId, index)
  if (after === before || after.every((s) => before.find((b) => b.id === s.id)?.order === s.order))
    return false
  // Shown at once; as it was when Deck refuses
  setStacks(accountId, boardId, after)
  const changed = after.filter((s) => before.find((b) => b.id === s.id)?.order !== s.order)
  const moved = await online(accountId, async () => {
    await deck(accountId).reorderStack(boardId, stackId, index, changed)
    return true
  })
  if (!moved) {
    setStacks(accountId, boardId, before)
    return false
  }
  return true
}

/**
 * Makes a list the board's "done" list, or no longer (Deck marks the cards in it done, and those moved
 * into it later); the board is read again for its cards. Whether it changed.
 */
export async function setDoneList(accountId: string, stack: DeckStack, on: boolean): Promise<boolean> {
  const done = await online(accountId, async () => {
    await deck(accountId).setDoneStack(stack.boardId, stack.id, on)
    return true
  })
  if (!done) return false
  patch(accountId, (a) => ({
    stacks: {
      ...a.stacks,
      [stack.boardId]: (a.stacks[stack.boardId] ?? []).map((s) => ({
        ...s,
        doneColumn: s.id === stack.id ? on : on ? false : s.doneColumn
      }))
    }
  }))
  keep(accountId, stack.boardId)
  await loadBoard(accountId, stack.boardId)
  return true
}
