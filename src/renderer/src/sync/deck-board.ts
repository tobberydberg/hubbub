import { t } from '@renderer/i18n'
import { deck } from '@renderer/api/deck'
import type { DeckBoard, DeckShare, ShareRights } from '@renderer/lib/deck'
import { setApp } from '@renderer/store/app'
import { deckOf, keep, loadBoard, online, patch, type BoardDialog } from './deck'

// A board's own settings in Deck, besides its name and colour (see deck.ts): whom it's shared with and
// what they may do. They need the connection, as on the web; only those who may manage the board change
// them (Deck refuses the others).

/** Opens one of a board's dialogs (null: closes it) */
export function openBoardDialog(accountId: string, dialog: BoardDialog | null): void {
  patch(accountId, { dialog })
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
