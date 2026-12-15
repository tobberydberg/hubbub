import { useState } from 'react'
import { CloudOff, CloudUpload, LoaderCircle, MessageSquare, Search, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { useAttachments } from '@renderer/store/attachments'
import { copiesSize, groupLabel, isChatSend, LARGE_COPIES, outboxGroups } from '@renderer/lib/chat-outbox'
import { formatBytes } from '@renderer/lib/messages'
import { openRoom } from '@renderer/sync/actions'
import { retryHeld } from '@renderer/sync/chat-outbox'
import { usePrefs } from '@renderer/store/prefs'
import {
  dismissProblems,
  replayPending,
  retryChange,
  useOffline,
  useShowingCached
} from '@renderer/sync/offline'
import { anchorFrom, Popover, type Anchor } from './Menu'
import { jobCounts } from '@renderer/lib/event-jobs'
import { editSave, retrySave, useEventJobs } from '@renderer/sync/event-jobs'
import { BetaBadge } from './BetaBadge'
import { dateLocale } from '@renderer/lib/locale'

// Working offline, said quietly: a button top right while changes made offline wait to be sent (or
// couldn't be made), with the list of them; and a line in Mail, Calendar, Tasks and Notes while they
// show what's kept on this computer. The same button says when events are being saved or deleted in the
// background ("Saving 1 event"), and lists those that couldn't be saved, with Retry and Edit. Chat
// messages waiting are listed by conversation, under Messages ("2 messages to Design team").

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
  const jobs = useEventJobs((s) => s.jobs)
  const boxes = useAttachments((s) => s.byDraft)
  const work = jobCounts(jobs)
  const busy = work.saving + work.deleting
  const waiting = Object.values(queues).reduce((n, q) => n + q.length, 0)
  const failed = Object.values(problems).reduce((n, p) => n + p.length, 0) + work.failed
  if (!waiting && !failed && !busy) return null
  // Copies of files kept on this computer for chat messages, said past about 500 MB
  const copies = copiesSize(queues, boxes)
  // Events being saved or deleted, said in words on the button
  const working = work.saving
    ? t('pending.savingEvents', { count: work.saving })
    : work.deleting
      ? t('pending.deletingEvents', { count: work.deleting })
      : null
  const title =
    working ??
    (sending
      ? t('pending.sendingTitle')
      : waiting
        ? t('pending.waitingTitle', { count: waiting })
        : t('pending.failedTitle', { count: failed }))
  return (
    <>
      <button
        className={`gh-icon-btn pending-btn${anchor ? ' active' : ''}${failed ? ' failed' : ''}${working ? ' working' : ''}`}
        title={title}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => setAnchor(anchor ? null : anchorFrom(e.currentTarget, 'right'))}
      >
        {sending || working ? (
          <LoaderCircle size={16} className="spin" />
        ) : failed && !waiting ? (
          <TriangleAlert size={16} />
        ) : (
          <CloudUpload size={16} />
        )}
        {working && <span className="pending-working">{working}</span>}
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
              {waiting || failed > work.failed ? t('pending.title') : t('pending.eventsTitle')}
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
            {jobs.some((j) => j.kind === 'save' && j.state !== 'waiting') && (
              <div className="pending-server">
                {jobs.map((j) =>
                  j.kind !== 'save' ? null : j.state === 'failed' ? (
                    <div key={j.id} className="pending-row problem">
                      <TriangleAlert size={14} />
                      <span className="pending-label">
                        {t('pending.eventNotSaved', { title: j.event.title, error: j.error ?? '' })}
                      </span>
                      <button className="link-btn" onClick={() => retrySave(j.id)}>
                        {t('actions.retry')}
                      </button>
                      <button
                        className="link-btn"
                        onClick={() => {
                          setAnchor(null)
                          editSave(j.id)
                        }}
                      >
                        {t('actions.edit')}
                      </button>
                    </div>
                  ) : (
                    <div key={j.id} className="pending-row">
                      <LoaderCircle size={14} className="spin" />
                      <span className="pending-label">
                        {t('pending.eventSaving', { title: j.event.title })}
                      </span>
                    </div>
                  )
                )}
              </div>
            )}
            {order.map((id) => {
              const all = queues[id] ?? []
              const queue = all.filter((c) => !isChatSend(c))
              const messages = outboxGroups(all)
              const bad = problems[id] ?? []
              if (!all.length && !bad.length) return null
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
                  {messages.length > 0 && <div className="pending-group">{t('pending.messages')}</div>}
                  {messages.map((g) => (
                    <div key={g.token} className={`pending-row${g.held.length ? ' problem' : ''}`}>
                      {g.held.length ? <TriangleAlert size={14} /> : <MessageSquare size={14} />}
                      <span className="pending-label">
                        {g.held.length
                          ? t('pending.notDone', { label: groupLabel(g), error: g.held[0].error })
                          : groupLabel(g)}
                      </span>
                      {g.held.length > 0 && (
                        <button
                          className="link-btn"
                          disabled={sending}
                          onClick={() =>
                            void retryHeld(
                              id,
                              g.held.map((c) => c.id)
                            )
                          }
                        >
                          {t('actions.tryAgain')}
                        </button>
                      )}
                      {accounts[id]?.rooms[g.token] && (
                        <button
                          className="link-btn"
                          onClick={() => {
                            setAnchor(null)
                            openRoom(id, g.token)
                          }}
                        >
                          {t('actions.open')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          {copies > LARGE_COPIES && (
            <p className="pending-foot pending-large">
              {t('pending.largeCopies', { size: formatBytes(copies) })}
            </p>
          )}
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
