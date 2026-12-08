import { useState } from 'react'
import { CloudOff, CloudUpload, LoaderCircle, Search, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  dismissProblems,
  replayPending,
  retryChange,
  useOffline,
  useShowingCached
} from '@renderer/sync/offline'
import { anchorFrom, Popover, type Anchor } from './Menu'
import { BetaBadge } from './BetaBadge'
import { dateLocale } from '@renderer/lib/locale'

// Working offline, said quietly: a button top right while changes made offline wait to be sent (or
// couldn't be made), with the list of them; and a line in Mail, Calendar, Tasks and Notes while they
// show what's kept on this computer.

const time = (ms: number): string =>
  new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })

export function PendingChangesButton() {
  const { t } = useTranslation()
  const queues = useOffline((s) => s.queues)
  const problems = useOffline((s) => s.problems)
  const sending = useOffline((s) => Object.values(s.sending).some(Boolean))
  const accounts = useApp((s) => s.accounts)
  const order = useApp((s) => s.accountOrder)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const waiting = Object.values(queues).reduce((n, q) => n + q.length, 0)
  const failed = Object.values(problems).reduce((n, p) => n + p.length, 0)
  if (!waiting && !failed) return null
  const title = sending
    ? t('pending.sendingTitle')
    : waiting
      ? t('pending.waitingTitle', { count: waiting })
      : t('pending.failedTitle', { count: failed })
  return (
    <>
      <button
        className={`gh-icon-btn pending-btn${anchor ? ' active' : ''}${failed ? ' failed' : ''}`}
        title={title}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => setAnchor(anchor ? null : anchorFrom(e.currentTarget, 'right'))}
      >
        {sending ? (
          <LoaderCircle size={16} className="spin" />
        ) : failed && !waiting ? (
          <TriangleAlert size={16} />
        ) : (
          <CloudUpload size={16} />
        )}
        {waiting > 0 && <span className="pending-count">{waiting > 99 ? '99+' : waiting}</span>}
      </button>
      {anchor && (
        <Popover
          anchor={anchor}
          onClose={() => setAnchor(null)}
          className="popover notif-panel pending-panel"
        >
          <div className="notif-head">
            <h3>
              {t('pending.title')}
              <BetaBadge />
            </h3>
            {waiting > 0 && (
              <button
                className="notif-clear"
                disabled={sending}
                onClick={() => {
                  for (const id of order) void replayPending(id)
                }}
              >
                {sending ? t('status.sending') : t('pending.sendNow')}
              </button>
            )}
          </div>
          <div className="notif-list">
            {order.map((id) => {
              const queue = queues[id] ?? []
              const bad = problems[id] ?? []
              if (!queue.length && !bad.length) return null
              return (
                <div key={id} className="pending-server">
                  {order.length > 1 && <div className="pending-server-name">{accounts[id]?.info.label}</div>}
                  {bad.map((p) => (
                    <div key={p.id} className="pending-row problem">
                      <TriangleAlert size={14} />
                      <span className="pending-label">
                        {t('pending.notDone', { label: p.label, error: p.text })}
                      </span>
                    </div>
                  ))}
                  {bad.length > 0 && (
                    <button className="link-btn pending-dismiss" onClick={() => dismissProblems(id)}>
                      {t('pending.dismiss')}
                    </button>
                  )}
                  {queue.map((c) => (
                    <div key={c.id} className={`pending-row${c.error ? ' problem' : ''}`}>
                      {c.error ? <TriangleAlert size={14} /> : <CloudUpload size={14} />}
                      <span className="pending-label">
                        {c.error ? t('pending.notDone', { label: c.label, error: c.error }) : c.label}
                      </span>
                      {c.error ? (
                        <button
                          className="link-btn"
                          disabled={sending}
                          onClick={() => void retryChange(id, c.id)}
                        >
                          {t('actions.tryAgain')}
                        </button>
                      ) : (
                        <span className="pending-time">{time(c.at)}</span>
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          {waiting > 0 && <p className="pending-foot">{t('pending.foot')}</p>}
        </Popover>
      )}
    </>
  )
}

/**
 * A line saying a part shows what's kept on this computer, for want of a connection: when Nextcloud
 * can't be reached, or (`part`) when the part itself found its server unreachable (a mail server)
 */
export function OfflineNotice({
  accountId,
  part,
  ownServer
}: {
  accountId: string
  part: string
  /** It has a server of its own (mail from a mail server), not Nextcloud */
  ownServer?: boolean
}) {
  const { t } = useTranslation()
  const unreachable = useApp(
    (s) => !s.networkOnline || (!ownServer && s.accounts[accountId]?.status === 'offline')
  )
  const cached = useShowingCached(accountId, part)
  const waiting = useOffline((s) => (s.queues[accountId] ?? []).length)
  if (!unreachable && !cached) return null
  return (
    <div className="offline-notice" role="status">
      <CloudOff size={14} />
      <span>{waiting > 0 ? t('pending.offlineWaiting', { count: waiting }) : t('pending.offline')}</span>
    </div>
  )
}

/** Over search results found offline, among the mail kept on this computer */
export function KeptSearchNote() {
  const { t } = useTranslation()
  const keep = usePrefs((s) => s.mailOfflineKeep)
  return (
    <div className="offline-notice" role="status">
      <Search size={14} />
      <span>
        {typeof keep === 'number' ? t('pending.keptSearchDays', { count: keep }) : t('pending.keptSearch')}
      </span>
    </div>
  )
}
