import { useTranslation } from 'react-i18next'
import { ExternalLink, SquareKanban } from 'lucide-react'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { deckBoardOfList, deckTask } from '@renderer/lib/deck'
import type { Task } from '@renderer/lib/tasks'
import { useFeature } from '@renderer/sync/features'
import { openInDeckWeb, showDeckCard } from '@renderer/sync/deck'

// In Tasks, over a list that is a board in Deck (or a card's details from one): its cards are changed in
// Deck, where it opens (in Hubbub when Deck is on, else in Nextcloud). Ticking a card off works here too.

export function DeckTaskNote({
  accountId,
  list,
  task,
  small
}: {
  accountId: string
  list: CalendarInfo
  task?: Task
  small?: boolean
}) {
  const { t } = useTranslation('deck')
  const inHubbub = useFeature(accountId, 'deck')
  const boardId = deckBoardOfList(list.href)
  if (boardId === null) return null
  const cardId = task ? (deckTask(task)?.cardId ?? null) : null
  const open = (): void =>
    inHubbub ? showDeckCard(accountId, boardId, cardId) : openInDeckWeb(accountId, boardId, cardId)
  return (
    <p className={`tasks-view-only deck-task-note${small ? ' small' : ''}`}>
      <SquareKanban size={small ? 13 : 14} />
      <span>{t('deck.tasks.fromDeck', { name: list.name.replace(/^Deck: /, '') })}</span>
      <button className="link-btn" onClick={open}>
        {!inHubbub && <ExternalLink size={12} />}{' '}
        {cardId ? t('deck.tasks.openCard') : t('deck.tasks.openBoard')}
      </button>
    </p>
  )
}
