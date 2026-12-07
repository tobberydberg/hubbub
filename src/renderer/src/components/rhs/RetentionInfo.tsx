import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, MessageCircleQuestion } from 'lucide-react'
import type { Room } from '@shared/talk-types'
import { expiryOf } from '@renderer/lib/retention'
import { formatAt } from '@renderer/lib/time'
import { hasFeature, type AccountState } from '@renderer/store/app'
import { askToKeep, keepConversation } from '@renderer/sync/moderation'
import { canKeep } from '../channel/KeepBar'

/** In a meeting conversation's Info panel: when Talk deletes it, and keeping it */
export function RetentionInfo({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const [busy, setBusy] = useState(false)
  const expiry = expiryOf(room, account.caps)
  if (!expiry) return null
  return (
    <div className="info-block">
      <div className="label">
        <Archive size={12} /> {t('retention.keptUntil')}
      </div>
      <div>{t('retention.text', { rule: expiry.rule, at: formatAt(expiry.at) })}</div>
      {canKeep(account, room) ? (
        <button
          className="btn btn-tertiary small"
          style={{ marginTop: 8 }}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await keepConversation(account.info.id, room)
            setBusy(false)
          }}
        >
          <Archive size={14} /> {t('retention.keep')}
        </button>
      ) : !hasFeature(account, 'unbind-conversation') ? (
        <div className="mod-sub" style={{ marginTop: 6 }}>
          {t('retention.cannotKeep')}
        </div>
      ) : (
        <>
          <div className="mod-sub" style={{ marginTop: 6 }}>
            {t('retention.onlyModerators')}
          </div>
          <button
            className="btn btn-tertiary small"
            style={{ marginTop: 8 }}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await askToKeep(account.info.id, room, formatAt(expiry.at))
              setBusy(false)
            }}
          >
            <MessageCircleQuestion size={14} /> {t('retention.askModerators')}
          </button>
        </>
      )}
    </div>
  )
}
