import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import { shareKey, sortShares, type DeckBoard, type DeckShare, type ShareRights } from '@renderer/lib/deck'
import { shareKind } from '@renderer/lib/sharing'
import { changeShare, openBoardDialog, shareBoard, unshareBoard } from '@renderer/sync/deck-board'
import { Modal } from '../common/Modal'
import { ShareIcon, ShareSearch } from '../files/SharePanel'

// Whom a board is shared with: people, groups and teams, and what each may do on it (change its cards,
// share it on, manage it). Those who may manage the board add people from the same search as sharing a
// file, change what they may do and stop sharing with them; the others see whom it's shared with.

/** Whom Deck shares boards with: people, groups and teams (where the server has them) */
const SHARE_TYPES = [0, 1, 7]

const RIGHTS: (keyof ShareRights)[] = ['edit', 'share', 'manage']

export function DeckSharing({ accountId, board }: { accountId: string; board: DeckBoard }) {
  const { t } = useTranslation(['deck', 'common'])
  const close = (): void => openBoardDialog(accountId, null)
  const manage = board.permissions.manage
  const shares = sortShares(board.shares ?? [])
  const exclude = [shareKey(0, board.owner.uid), ...shares.map((s) => shareKey(s.type, s.who.uid))]
  return (
    <Modal
      title={t('deck2.sharing.title', { title: board.title })}
      onClose={close}
      footer={
        <button className="btn btn-primary" onClick={close}>
          {t('common:actions.done')}
        </button>
      }
    >
      <p className="modal-text">{manage ? t('deck2.sharing.intro') : t('deck2.sharing.introViewOnly')}</p>
      {manage && (
        <ShareSearch
          accountId={accountId}
          itemType="file"
          shareTypes={SHARE_TYPES}
          exclude={exclude}
          placeholder={t('deck2.sharing.search')}
          onPick={(s) => void shareBoard(accountId, board, s.shareType, s.shareWith)}
        />
      )}
      <div className="deck2-shares" role="list" aria-label={t('deck2.sharing.listLabel')}>
        <div className="share-row" role="listitem">
          <div className="share-row-main">
            <ShareIcon accountId={accountId} shareType={0} who={board.owner.uid} />
            <span className="share-row-text">
              <span className="share-row-name">{board.owner.name}</span>
              <span className="share-row-sub">{t('deck2.sharing.owner')}</span>
            </span>
          </div>
        </div>
        {shares.map((s) => (
          <ShareLine key={s.id} accountId={accountId} board={board} share={s} manage={manage} />
        ))}
        {!shares.length && <p className="help">{t('deck2.sharing.none')}</p>}
      </div>
    </Modal>
  )
}

function ShareLine({
  accountId,
  board,
  share,
  manage
}: {
  accountId: string
  board: DeckBoard
  share: DeckShare
  manage: boolean
}) {
  const { t } = useTranslation('deck')
  const label: Record<keyof ShareRights, string> = {
    edit: t('deck2.sharing.edit'),
    share: t('deck2.sharing.share'),
    manage: t('deck2.sharing.manage')
  }
  const allowed = RIGHTS.filter((r) => share[r])
  return (
    <div className="share-row" role="listitem">
      <div className="share-row-main">
        <ShareIcon accountId={accountId} shareType={share.type} who={share.who.uid} />
        <span className="share-row-text">
          <span className="share-row-name">{share.who.name}</span>
          <span className="share-row-sub">
            {shareKind(share.type)}
            {!manage &&
              ` · ${allowed.length ? allowed.map((r) => label[r]).join(', ') : t('deck2.sharing.viewOnly')}`}
          </span>
        </span>
        {manage && (
          <button
            className="icon-btn small"
            title={t('deck2.sharing.removeName', { name: share.who.name })}
            onClick={() => unshareBoard(accountId, board, share)}
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
      {manage && (
        <div
          className="deck2-rights"
          role="group"
          aria-label={t('deck2.sharing.rightsOf', { name: share.who.name })}
        >
          {RIGHTS.map((r) => (
            <label key={r} className="share-check">
              <input
                type="checkbox"
                checked={share[r]}
                onChange={(e) =>
                  void changeShare(accountId, board, share, {
                    edit: share.edit,
                    share: share.share,
                    manage: share.manage,
                    [r]: e.target.checked
                  })
                }
              />
              {label[r]}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
