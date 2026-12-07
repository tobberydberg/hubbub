import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Inbox,
  Lock,
  Paperclip,
  PenLine,
  RotateCw,
  Send,
  ShieldCheck,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { DraftRef } from '@renderer/api/mail'
import { shortName, textToHtml } from '@renderer/lib/mail-compose'
import { outboxOf, type OutboxData } from '@renderer/lib/mail-outbox'
import { formatBytes } from '@renderer/lib/messages'
import type { PendingChange } from '@renderer/lib/offline-queue'
import { setApp, showToast } from '@renderer/store/app'
import { useMail, type MailPlace } from '@renderer/store/mail'
import { newMessage, openPlace } from '@renderer/sync/mail'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { dropFromOutbox, openOutbox, type OutboxMessage } from '@renderer/sync/mail-outbox'
import { retryChange, useOffline } from '@renderer/sync/offline'
import { MailFrame } from './MailFrame'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

// The Outbox in Mail: messages sent while offline (or while their server couldn't be reached), waiting
// to go in the order they were sent. It shows in the folder list only while something waits. A message
// can be read, taken back to write on, or taken out; one that couldn't be sent says why, to try again.

type OutboxItem = PendingChange & { data: OutboxData }

const NONE: OutboxItem[] = []

/** The messages in the Outbox of a server's Mail, in the order they go */
export function useOutbox(accountId: string): OutboxItem[] {
  const queue = useOffline((s) => s.queues[accountId])
  const backend = useMail((s) => s.accounts[accountId]?.backend) ?? sourceOf(accountId)
  return useMemo(() => (queue ? outboxOf(queue, backend) : NONE), [queue, backend])
}

/** The message open in the Outbox, by its change's id */
const useOpen = create<{ id: string | null }>(() => ({ id: null }))

const when = (ms: number): string =>
  new Date(ms).toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })

const goes = (d: OutboxData): string =>
  d.sendAt
    ? t('mail:outbox.toSend', { when: when(d.sendAt) })
    : t('mail:outbox.sentWaiting', { when: when(d.queuedAt) })

/** In the folder list, while something waits */
export function OutboxFolder({ accountId, place }: { accountId: string; place: MailPlace | null }) {
  const { t } = useTranslation(['mail', 'common'])
  const items = useOutbox(accountId)
  if (!items.length) return null
  const failed = items.some((c) => c.error)
  return (
    <button
      className={`cal-item outbox-folder${place?.kind === 'outbox' ? ' active' : ''}`}
      title={failed ? t('outbox.someFailed') : t('outbox.waiting')}
      onClick={() => void openPlace(accountId, { kind: 'outbox' })}
    >
      <Send size={16} />
      <span className="cal-item-name">{t('outbox.name')}</span>
      <span className={`mail-unread${failed ? ' outbox-failed' : ''}`}>{items.length}</span>
    </button>
  )
}

/** Takes a message out of the Outbox into the composer, to write on and send again */
async function edit(accountId: string, c: OutboxItem): Promise<void> {
  try {
    const d = c.data
    const m = await openOutbox(accountId, d)
    const before = useMail.getState().compose?.id
    await newMessage(accountId, {
      account: d.account,
      identityId: d.identityId,
      to: d.to,
      cc: d.cc,
      bcc: d.bcc,
      subject: d.subject,
      startHtml: m.plain ? textToHtml(m.text) : m.html,
      text: m.text,
      plain: m.plain,
      attachments: m.attachments,
      receipt: !!d.receipt,
      ...(d.inReplyTo ? { inReplyTo: d.inReplyTo } : {}),
      ...(d.references ? { references: d.references } : {}),
      ...(d.security ? { security: d.security, securityAuto: false } : {}),
      ...(d.answers ? { answers: d.answers } : {}),
      ...(d.forwards ? { forwards: d.forwards } : {}),
      ...(d.replaces ? { replaces: d.replaces } : {}),
      ...((m.draft ?? d.draft) ? { draft: (m.draft ?? d.draft) as DraftRef } : {}),
      saved: 'changed'
    })
    const now = useMail.getState().compose
    if (!now || now.id === before) return
    await dropFromOutbox(accountId, c)
    if (useOpen.getState().id === c.id) useOpen.setState({ id: null })
    showToast(t('mail:outbox.takenOut'))
  } catch (err) {
    showToast(
      t('mail:outbox.openFailed', { error: err instanceof Error ? err.message : String(err) }),
      'error'
    )
  }
}

function cancel(accountId: string, c: OutboxItem): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('mail:outbox.cancelTitle'),
      body: t('mail:outbox.cancelBody', { subject: c.data.subject || t('mail:message.noSubjectPlain') }),
      confirmLabel: t('mail:outbox.dontSend'),
      danger: true,
      onConfirm: () => {
        if (useOpen.getState().id === c.id) useOpen.setState({ id: null })
        void dropFromOutbox(accountId, c)
      }
    }
  })
}

function Buttons({ accountId, c, busy }: { accountId: string; c: OutboxItem; busy: boolean }) {
  const { t } = useTranslation(['mail', 'common'])
  return (
    <div className="mail-row-buttons" onClick={(e) => e.stopPropagation()}>
      {c.error && (
        <button
          className="btn btn-tertiary small"
          disabled={busy}
          onClick={() => void retryChange(accountId, c.id)}
        >
          <RotateCw size={13} /> {t('common:actions.tryAgain')}
        </button>
      )}
      <button className="btn btn-tertiary small" disabled={busy} onClick={() => void edit(accountId, c)}>
        <PenLine size={13} /> {t('common:actions.edit')}
      </button>
      <button className="btn btn-tertiary small" disabled={busy} onClick={() => cancel(accountId, c)}>
        <Trash2 size={13} /> {t('outbox.dontSend')}
      </button>
    </div>
  )
}

/** The Outbox's list, where the folder's messages would be */
export function OutboxList({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const items = useOutbox(accountId)
  const open = useOpen((s) => s.id)
  const busy = useOffline((s) => !!s.sending[accountId])
  return (
    <>
      <div className="mail-list-head">
        <div className="mail-list-title">
          <span className="mail-list-name">{t('outbox.name')}</span>
        </div>
        <p className="mail-list-note">{busy ? t('outbox.listNoteSending') : t('outbox.listNote')}</p>
      </div>
      <div className="mail-list">
        {!items.length ? (
          <div className="mail-list-none">
            <Inbox size={36} strokeWidth={1.5} />
            {t('outbox.nothingWaits')}
          </div>
        ) : (
          items.map((c) => {
            const d = c.data
            return (
              <div
                key={c.id}
                className={`mail-row scheduled outbox-row${open === c.id ? ' selected' : ''}`}
                role="option"
                aria-selected={open === c.id}
                onClick={() => useOpen.setState({ id: c.id })}
              >
                <div className="mail-row-main">
                  <div className="mail-row-top">
                    <span className="mail-row-from">
                      {t('message.toList', {
                        names: [...d.to, ...d.cc, ...d.bcc].map(shortName).join(', ') || t('message.nobody')
                      })}
                    </span>
                    <span className="mail-row-date">{goes(d)}</span>
                  </div>
                  <div className="mail-row-subject">
                    {d.security?.encrypt && <Lock size={12} />} {d.subject || t('message.noSubject')}
                    {d.attachments.length > 0 && <Paperclip size={12} />}
                  </div>
                  {c.error && (
                    <div className="mail-row-preview error">
                      <TriangleAlert size={12} /> {t('outbox.couldNotSend', { error: c.error })}
                    </div>
                  )}
                  <Buttons accountId={accountId} c={c} busy={busy} />
                </div>
              </div>
            )
          })
        )}
      </div>
    </>
  )
}

/** A message in the Outbox, read where messages are read */
export function OutboxReader({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const items = useOutbox(accountId)
  const id = useOpen((s) => s.id)
  const busy = useOffline((s) => !!s.sending[accountId])
  const c = items.find((x) => x.id === id)
  const [shown, setShown] = useState<{ id: string; m?: OutboxMessage; error?: string } | null>(null)
  const dataId = c?.data.id
  useEffect(() => {
    if (!c) return
    let alive = true
    openOutbox(accountId, c.data).then(
      (m) => alive && setShown({ id: c.id, m }),
      (err: unknown) =>
        alive && setShown({ id: c.id, error: err instanceof Error ? err.message : String(err) })
    )
    return () => {
      alive = false
    }
    // Read again only for another message
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, dataId])
  if (!c) {
    return (
      <div className="empty-state">
        <Send size={56} strokeWidth={1.5} />
        <h2>{items.length ? t('outbox.noneOpen') : t('outbox.nothingWaits')}</h2>
        <p>{items.length ? t('outbox.chooseOne') : t('outbox.allSent')}</p>
      </div>
    )
  }
  const d = c.data
  const m = shown?.id === c.id ? shown : null
  return (
    <div className="mail-reader">
      <header className="mail-reader-head">
        <button
          className="icon-btn mail-reader-back"
          title={t('common:actions.back')}
          onClick={() => useOpen.setState({ id: null })}
        >
          <ArrowLeft size={18} />
        </button>
        <div className="mail-reader-subject">
          <h2>{d.subject || t('message.noSubject')}</h2>
        </div>
      </header>
      <div className="mail-reader-scroll">
        <article className="mail-message">
          <header className="mail-message-head">
            <div className="mail-message-who">
              <div className="mail-message-from">
                <span className="mail-from-name">{d.from.name || d.from.email}</span>
                {d.from.name && <span className="mail-from-address">{d.from.email}</span>}
              </div>
              <div className="mail-message-to">
                {d.bcc.length
                  ? t('message.toBcc', {
                      names: [...d.to, ...d.cc].map(shortName).join(', ') || t('message.nobody'),
                      bcc: d.bcc.map(shortName).join(', ')
                    })
                  : t('message.to', {
                      names: [...d.to, ...d.cc].map(shortName).join(', ') || t('message.nobody')
                    })}
              </div>
            </div>
            <span className="mail-message-date">{goes(d)}</span>
          </header>
          <div className={`mail-banner${c.error ? ' error' : ''}`}>
            {c.error ? <TriangleAlert size={15} /> : <Send size={15} />}
            <span>
              {c.error ? t('outbox.couldNotSend', { error: c.error }) : t('outbox.inOutbox')}
              {d.security && (d.security.sign || d.security.encrypt) && (
                <>
                  {' '}
                  <ShieldCheck size={13} />{' '}
                  {d.backend === 'nextcloud'
                    ? t(d.security.encrypt ? 'outbox.encryptedByNextcloud' : 'outbox.signedByNextcloud')
                    : t(d.security.encrypt ? 'outbox.encryptedWhenSent' : 'outbox.signedWhenSent')}
                </>
              )}
            </span>
          </div>
          <Buttons accountId={accountId} c={c} busy={busy} />
          {!m ? (
            <div className="mail-message-loading">
              <div className="spinner small" />
            </div>
          ) : m.error ? (
            <div className="mail-banner error">
              <span>{t('outbox.couldNotRead', { error: m.error })}</span>
            </div>
          ) : (
            <>
              <MailFrame html={m.m?.plain ? textToHtml(m.m.text) : (m.m?.html ?? '')} plain={!!m.m?.plain} />
              {d.attachments.length > 0 && (
                <div className="mail-attachments">
                  <div className="mail-attachments-head">
                    {t('message.attachments', { count: d.attachments.length })}
                  </div>
                  <div className="mail-attachment-list">
                    {d.attachments.map((a, i) => (
                      <div key={i} className="mail-attachment">
                        <span className="mail-attachment-open">
                          <Paperclip size={16} />
                          <span className="mail-attachment-name">{a.name}</span>
                          {a.size > 0 && <span className="mail-attachment-size">{formatBytes(a.size)}</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </article>
      </div>
    </div>
  )
}
