import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, Video, X } from 'lucide-react'
import type { Room } from '@shared/talk-types'
import type { ServerNotification } from '@renderer/api/talk'
import type { AccountState } from '@renderer/store/app'
import { dismissNotification, runNotificationAction } from '@renderer/sync/notifications'
import { dismissAction, recordingNotices, shareAction } from '@renderer/sync/recordings'

// A call's recording (or transcript, or summary) is ready: like Talk, you can share it in the chat or
// dismiss it. Only whoever started the recording gets this, and it goes away everywhere once answered.

const SHOWN = 2

export function RecordingBar({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  // The newest two; the rest wait in the notification bell
  const notices = recordingNotices(account.notifications, room.token).reverse()
  if (!notices.length) return null
  const more = notices.length - SHOWN
  return (
    <>
      {notices.slice(0, SHOWN).map((n) => (
        <Notice key={n.notification_id} accountId={account.info.id} n={n} />
      ))}
      {more > 0 && <div className="recording-more">{t('recording.more', { count: more })}</div>}
    </>
  )
}

function Notice({ accountId, n }: { accountId: string; n: ServerNotification }) {
  const { t } = useTranslation('chat')
  const [busy, setBusy] = useState(false)
  const share = shareAction(n)
  const dismiss = dismissAction(n)
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  const text = /transcript|summary/i.test(n.subject)
  return (
    <div className="keep-bar recording-bar">
      {text ? <FileText size={16} /> : <Video size={16} />}
      <span className="keep-text">
        <strong>{n.subject}</strong>
        {n.message && <span className="keep-when"> {n.message}</span>}
      </span>
      {share && (
        <button
          className="ev-btn"
          disabled={busy}
          onClick={() => void run(() => runNotificationAction(accountId, n, share))}
        >
          {t('recording.shareInChat')}
        </button>
      )}
      <button
        className="icon-btn small"
        title={t('recording.dismiss')}
        disabled={busy}
        onClick={() =>
          void run(() =>
            dismiss
              ? runNotificationAction(accountId, n, dismiss)
              : dismissNotification(accountId, n.notification_id)
          )
        }
      >
        <X size={15} />
      </button>
    </div>
  )
}
