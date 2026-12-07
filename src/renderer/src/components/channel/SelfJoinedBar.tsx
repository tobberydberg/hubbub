import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link2, X } from 'lucide-react'
import { ParticipantType, type Room } from '@shared/talk-types'
import type { AccountState } from '@renderer/store/app'
import { stayInConversation } from '@renderer/sync/visited'

// You're in this conversation through its link, not invited: Talk removes you when you leave it, and
// it drops off your list (in every app). Offers to stay, or to ask the moderators to add you.

export function SelfJoinedBar({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState(false)
  if (hidden || room.participantType !== ParticipantType.UserSelfJoined) return null
  const listed = (room.listable ?? 0) >= 1
  return (
    <div className="keep-bar">
      <Link2 size={16} />
      <span className="keep-text">{t('selfJoined.text')}</span>
      <button
        className="ev-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await stayInConversation(account.info.id, room)
          setBusy(false)
        }}
      >
        {listed ? t('selfJoined.joinPermanently') : t('selfJoined.askToBeAdded')}
      </button>
      <button className="icon-btn small" title={t('common:actions.hide')} onClick={() => setHidden(true)}>
        <X size={15} />
      </button>
    </div>
  )
}
