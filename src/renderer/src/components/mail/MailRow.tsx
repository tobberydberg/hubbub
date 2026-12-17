import type { MouseEvent } from 'react'
import { BellOff, Check, Forward, Lock, Mail, MailOpen, Paperclip, Reply, Star, Trash2 } from 'lucide-react'
import type { MailSummary } from '@shared/mail'
import { useTranslation } from 'react-i18next'
import { shortName } from '@renderer/lib/mail-compose'
import { mailKey, type Conversation } from '@renderer/lib/mail-threads'
import { startDrag } from '@renderer/lib/drag'
import { dateLocale } from '@renderer/lib/locale'
import {
  deleteMessages,
  ownAddresses,
  selectRow,
  setSeen,
  setStarred,
  showInConversation
} from '@renderer/sync/mail'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { VipBadge } from '../common/VipStar'
import { LabelChips } from './LabelChips'
import { MAIL_DRAG } from './MailSidebar'
import { SenderAvatar } from './SenderAvatar'

// A row of Mail's list: a conversation (or one message), with its sender's picture, who it's from (or to,
// in Sent and Drafts), its subject and first words, and its date.

/** A date in the list: the time today, the weekday this week, else the day */
export const listWhen = (ms: number): string => {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
  if (now.getTime() - ms < 6 * 86_400_000) return d.toLocaleDateString(dateLocale(), { weekday: 'short' })
  return d.toLocaleDateString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  })
}

/** ↩ and ↪ by the date: you replied to the message, or forwarded it */
export function ReplyMarks({ m }: { m: MailSummary }) {
  const { t } = useTranslation('mail')
  if (!m.answered && !m.forwarded) return null
  return (
    <span className="mail-row-marks">
      {m.answered && (
        <span className="mail-row-mark replied" title={t('listUx.replied')}>
          <Reply size={13} aria-label={t('listUx.replied')} />
        </span>
      )}
      {m.forwarded && (
        <span className="mail-row-mark forwarded" title={t('listUx.forwarded')}>
          <Forward size={13} aria-label={t('listUx.forwarded')} />
        </span>
      )}
    </span>
  )
}

/**
 * The open conversation unfolded under its row: a line per message (newest first), each a dot on a dotted
 * line (filled when unread), with who it's from, replied or forwarded, and when, and under it its first words
 * (none, one line or two, as the list's preview setting says). A click
 * shows it in the reader; a right-click gives the menu for that one message.
 */
export function ConversationLines({
  accountId,
  onContextMenu
}: {
  accountId: string
  onContextMenu?: (e: MouseEvent, m: MailSummary) => void
}) {
  const { t } = useTranslation('mail')
  const open = useMail((s) => s.accounts[accountId]?.open)
  const preview = usePrefs((s) => s.mailPreview)
  if (!open || open.messages.length < 2) return null
  const own = ownAddresses(accountId)
  const show = (m: MailSummary): void => {
    showInConversation(accountId, m)
    const key = mailKey(m)
    // Once the reader has opened it
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.querySelector(`.mail-reader-scroll [data-key="${CSS.escape(key)}"]`)?.scrollIntoView({
          block: 'start',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        })
      )
    )
  }
  return (
    <div
      className="mail-thread"
      role="group"
      aria-label={t('listUx.thread.label', { count: open.messages.length })}
    >
      {open.messages
        .slice()
        .reverse()
        .map((m) => {
          const key = mailKey(m)
          const from = m.from[0]
          const mine = !!from && own.has(from.email.toLowerCase())
          const name = mine ? t('listUx.thread.you') : shortName(from) || t('message.nobody')
          return (
            <div
              key={key}
              role="option"
              aria-selected={open.shown === key}
              tabIndex={-1}
              className={`mail-subrow${m.seen ? '' : ' unread'}${open.shown === key ? ' shown' : ''}`}
              title={from?.email}
              onClick={(e) => {
                e.stopPropagation()
                show(m)
              }}
              onContextMenu={(e) => {
                e.stopPropagation()
                onContextMenu?.(e, m)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') show(m)
              }}
            >
              {/* Its dot on the conversation's line: filled when unread */}
              <span
                className="mail-subrow-dot"
                aria-label={m.seen ? undefined : t('listUx.thread.unread')}
                role={m.seen ? undefined : 'img'}
              />
              <span className="mail-subrow-head">
                <SenderAvatar accountId={accountId} address={from} name={shortName(from) || '?'} size={20} />
                <span className="mail-subrow-from">{name}</span>
                <ReplyMarks m={m} />
                <span className="mail-row-date" title={new Date(m.date).toLocaleString(dateLocale())}>
                  {listWhen(m.date)}
                </span>
              </span>
              {/* Its first words on a line of their own, as many as the list's own preview setting says */}
              {preview !== 'off' && m.preview && (
                <span className={`mail-subrow-preview${preview === 'two' ? ' two' : ''}`}>{m.preview}</span>
              )}
            </div>
          )
        })}
    </div>
  )
}

export function ConversationRow({
  accountId,
  c,
  selected,
  open,
  toRecipients,
  snoozedUntil,
  account,
  onClick,
  onContextMenu,
  onDoubleClick,
  muted
}: {
  accountId: string
  c: Conversation
  selected: boolean
  open: boolean
  /** Sent and Drafts: who it's to */
  toRecipients: boolean
  snoozedUntil?: number
  /** All accounts: whose it is (its name, and its address on hover) */
  account?: { label: string; email: string }
  onClick: (e: MouseEvent) => void
  onContextMenu: (e: MouseEvent) => void
  /** Opens it in a window of its own */
  onDoubleClick?: (e: MouseEvent) => void
  /** A muted conversation: new messages in it are marked read and don't notify */
  muted?: boolean
}) {
  const { t } = useTranslation(['mail', 'common'])
  // Settings → Mail → Reading: how much of the message shows, and where its labels do
  const preview = usePrefs((s) => s.mailPreview)
  const labelsAt = usePrefs((s) => s.mailLabelsInList)
  const top = c.messages[0]
  const labels = [
    ...new Map(
      c.messages.flatMap((m) => m.labels.map((keyword) => [keyword, { account: m.account, keyword }]))
    ).values()
  ]
  const people = toRecipients
    ? t('message.toList', { names: [...top.to, ...top.cc].map(shortName).join(', ') })
    : [...new Map(c.messages.map((m) => [m.from[0]?.email ?? '', shortName(m.from[0])])).values()]
        .reverse()
        .slice(0, 3)
        .join(', ')
  // The picture of who it's from (or, in Sent, to)
  const who = toRecipients ? (top.to[0] ?? top.cc[0]) : top.from[0]
  return (
    <div
      id={`mail-row-${encodeURIComponent(c.key)}`}
      role="option"
      aria-selected={selected}
      className={`mail-row preview-${preview}${c.unread ? ' unread' : ''}${selected ? ' selected' : ''}${open ? ' open' : ''}`}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      draggable
      onDragStart={(e) => {
        if (!selected) selectRow(accountId, c.key, 'open')
        // To another part too: an event, a conversation, Follow up
        startDrag(e, {
          kind: 'mail',
          accountId,
          subject: top.subject,
          from: {
            email: top.from[0]?.email ?? '',
            ...(top.from[0]?.name ? { name: top.from[0].name } : {})
          },
          date: top.date,
          key: c.key,
          ...(top.messageId ? { messageId: top.messageId } : {})
        })
        e.dataTransfer.setData(MAIL_DRAG, c.key)
      }}
    >
      {/* Unread, when it shows as a dot (Settings → Mail → Reading): beside who it's from */}
      <span className="mail-row-dot" />
      {/* The picture; while several are chosen, a tick on those chosen (the row's colour shows it too) */}
      <span className="mail-row-pic">
        <SenderAvatar
          accountId={accountId}
          address={who}
          name={shortName(who) || '?'}
          size={preview === 'off' ? 26 : 36}
        />
        {selected && (
          <span className="mail-row-tick" aria-hidden>
            <Check size={10} strokeWidth={3.5} />
          </span>
        )}
      </span>
      <div className="mail-row-main">
        <div className="mail-row-top">
          <span className="mail-row-from">
            {top.draft && <span className="mail-draft-tag">{t('list.draft')}</span>}
            {people || t('message.nobody')}
          </span>
          <VipBadge accountId={accountId} email={top.from[0]?.email} />
          {c.messages.length > 1 && <span className="mail-row-count">{c.messages.length}</span>}
          {top.encrypted && (
            <span title={t('list.encrypted')}>
              <Lock size={12} className="mail-row-icon" />
            </span>
          )}
          {c.hasAttachments && <Paperclip size={13} className="mail-row-icon" />}
          {muted && (
            <span title={t('mute.mutedMark')}>
              <BellOff size={13} className="mail-row-icon mail-row-muted" aria-label={t('mute.mutedMark')} />
            </span>
          )}
          {account && (
            <span className="mail-row-account" title={account.email}>
              {account.label}
            </span>
          )}
          <ReplyMarks m={top} />
          <span className="mail-row-date" title={new Date(top.date).toLocaleString(dateLocale())}>
            {snoozedUntil ? t('list.back', { when: listWhen(snoozedUntil) }) : listWhen(top.date)}
          </span>
        </div>
        <div className="mail-row-subject">
          <span className="mail-row-subject-text">{top.subject || t('message.noSubject')}</span>
          {labelsAt === 'subject' && labels.length > 0 && (
            <span className="mail-row-chips">
              <LabelChips accountId={accountId} labels={labels} />
            </span>
          )}
        </div>
        {preview !== 'off' && top.preview && (
          <div className={`mail-row-preview${preview === 'two' ? ' two' : ''}`}>{top.preview}</div>
        )}
        {labelsAt === 'row' && labels.length > 0 && (
          <div className="mail-row-labels">
            <LabelChips accountId={accountId} labels={labels} />
          </div>
        )}
      </div>
      {/* Under the mouse (or the keyboard): read or unread, star, delete (with Undo) */}
      <div className="mail-row-actions">
        <button
          className="mail-row-act"
          title={c.unread ? t('listUx.markRead') : t('listUx.markUnread')}
          aria-label={c.unread ? t('listUx.markRead') : t('listUx.markUnread')}
          onClick={(e) => {
            e.stopPropagation()
            void setSeen(accountId, c.messages, c.unread > 0)
          }}
        >
          {c.unread ? <MailOpen size={14} /> : <Mail size={14} />}
        </button>
        <button
          className={`mail-row-act mail-row-star${c.flagged ? ' on' : ''}`}
          title={c.flagged ? t('list.unstar') : t('list.star')}
          aria-label={c.flagged ? t('list.unstar') : t('list.star')}
          aria-pressed={c.flagged}
          onClick={(e) => {
            e.stopPropagation()
            void setStarred(accountId, c.messages, !c.flagged)
          }}
        >
          <Star size={14} />
        </button>
        <button
          className="mail-row-act"
          title={t('listUx.delete')}
          aria-label={t('listUx.delete')}
          onClick={(e) => {
            e.stopPropagation()
            void deleteMessages(accountId, c.messages)
          }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
}
