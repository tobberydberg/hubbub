import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, X } from 'lucide-react'
import type { Room } from '@shared/talk-types'
import { formatAt } from '@renderer/lib/time'
import { expiryOf } from '@renderer/lib/retention'
import { meetingEnd, OBJECT_TYPE_INSTANT_MEETING } from '@renderer/lib/events'
import { hasFeature, type AccountState } from '@renderer/store/app'
import { canModerate, keepConversation } from '@renderer/sync/moderation'

// Talk deletes meeting conversations by itself some time after the meeting, chat and all. Moderators
// get a bar to keep one for good, once the meeting is over (like Talk's own "Keep" in the chat).

/** Whether you can keep this conversation from being deleted */
export function canKeep(account: AccountState, room: Room): boolean {
  return hasFeature(account, 'unbind-conversation') && canModerate(room) && !!expiryOf(room, account.caps)
}

export function KeepBar({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  // Hidden for this conversation only (the bar stays mounted when you switch)
  const [hiddenFor, setHiddenFor] = useState<string | null>(null)
  const hidden = hiddenFor === room.token
  const [busy, setBusy] = useState(false)
  const expiry = expiryOf(room, account.caps)
  const over = room.objectType === OBJECT_TYPE_INSTANT_MEETING || meetingEnd(room) <= Date.now() / 1000
  if (hidden || !expiry || !over || !canKeep(account, room)) return null
  return (
    <div className="keep-bar">
      <Archive size={16} />
      <span className="keep-text">
        {t('keep.text', { rule: expiry.rule })}
        <span className="keep-when"> {t('keep.around', { at: formatAt(expiry.at) })}</span>
      </span>
      <button
        className="ev-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await keepConversation(account.info.id, room)
          setBusy(false)
        }}
      >
        {t('keep.keepForever')}
      </button>
      <button
        className="icon-btn small"
        title={t('common:actions.hide')}
        onClick={() => setHiddenFor(room.token)}
      >
        <X size={15} />
      </button>
    </div>
  )
}
