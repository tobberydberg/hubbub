import { t as translate } from '@renderer/i18n'
import { useEffect, useMemo, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  CloudOff,
  Download,
  ExternalLink,
  FileText,
  FolderUp,
  Forward,
  Image,
  Mail,
  MailOpen,
  Moon,
  MailX,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  Reply,
  ReplyAll,
  ShieldAlert,
  ShieldCheck,
  Lock,
  LockOpen,
  KeyRound,
  Star,
  Sun,
  Trash2
} from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useHasTalk } from '@renderer/sync/features'
import type { MailAttachment, MailBody, MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { calendarItems, eventWhen, type MailCalendarItem } from '@renderer/lib/mail-calendar'
import type { Answer } from '@renderer/lib/caldav'
import { invitationGlance, trashesInvitation } from '@renderer/lib/invitations'
import { startDrag } from '@renderer/lib/drag'
import { listPostAddress, parseAddresses, shortName } from '@renderer/lib/mail-compose'
import { labelName } from '@renderer/lib/mail-folders'
import { mailKey } from '@renderer/lib/mail-threads'
import { collapsesOnClick } from '@renderer/lib/mail-reader'
import { markQuoted } from '@renderer/lib/mail-quoted'
import { organizerDoubt, parseUnsubscribe, receiptAddress, senderWarnings } from '@renderer/lib/mail-trust'
import { formatBytes } from '@renderer/lib/messages'
import { resolveTheme } from '@renderer/lib/themes'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { eventsOf, useCalendar } from '@renderer/store/calendar'
import { contactsOf } from '@renderer/store/contacts'
import { useMail, type ReadMessage } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { calendarAccess, mayAnswer } from '@renderer/sync/calendar-access'
import { answerInvitation } from '@renderer/sync/calendar-edit'
import { addMailEvent, addTargets } from '@renderer/sync/mail-calendar'
import { refreshCalendars } from '@renderer/sync/calendar'
import { applyMailChange, mailChangePending } from '@renderer/sync/mail-invitations'
import { openMailEvent } from '@renderer/sync/mail-event-open'
import {
  archive,
  backendOf,
  closeConversation,
  composeNextInWindow,
  declineReceipt,
  deleteMessages,
  editDraft,
  folderOfMessage,
  inPlace,
  forward,
  recentRecipients,
  reply,
  sendReceipt,
  setSeen,
  setStarred,
  trashAnsweredInvitation,
  unsubscribeByMail,
  writeTo
} from '@renderer/sync/mail'
import { SenderAvatar } from './SenderAvatar'
import { openContactCard, openProfileCard } from '../common/ProfileCard'
import { userOf } from '@renderer/sync/person'
import { askPassphrase } from '@renderer/sync/passphrase'
import { anchorFrom, useMenuState } from '../common/Menu'
import { MessageMenu } from './MailMenus'
import { useReaderOps } from './reader-ops'
import { useMailWindows } from '@renderer/store/mail-windows'
import { windowDropped } from '@renderer/sync/mail-window'
import { AttachmentOpenMenu, hasOpenChoice, isCalendarFile } from './AttachmentOpenMenu'
import { MailFrame } from './MailFrame'
import { MessageDetails, MessageRecipients } from './MessageHeaders'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

// The conversation open: its subject and what can be done with it, then its messages, the newest or the
// oldest on top (Settings → Mail → Reading): the newest and the unread ones in full, the others as a line
// to open. Above a message's text, Mail says
// what it noticed (a sender it can't confirm, pictures it didn't load, a read receipt asked for, a
// mailing list to leave, an invitation).

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const fullDate = (ms: number): string =>
  new Date(ms).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })

export function MailReader({ accountId, win }: { accountId: string; win?: string }) {
  const { t } = useTranslation('mail')
  const talk = useHasTalk(accountId)
  const mainOpen = useMail((s) => s.accounts[accountId]?.open)
  // In a message's own window: that window's conversation, and the folder it was opened from
  const shownIn = useMailWindows((s) => (win ? s.windows.find((w) => w.id === win) : undefined))
  const open = win ? shownIn?.open : mainOpen
  const ops = useReaderOps(accountId)
  const here = (list: MailSummary[]): MailSummary[] => {
    if (!shownIn) return messagesHere(accountId, list)
    const inFolder = list.filter((m) => m.account === shownIn.account && m.folder === shownIn.folder)
    return inFolder.length ? inFolder : list.slice(-1)
  }
  // Gone from where it was (archived, deleted): out of its window, which closes once it holds none there
  const gone = (ms: MailSummary[]) => () => win && windowDropped(win, ms)
  const selectedCount = useMail((s) => s.accounts[accountId]?.selected.length ?? 0)
  const newestFirst = usePrefs((s) => s.mailConversationOrder !== 'oldest')
  const menu = useMenuState()

  if (!open) {
    return (
      <div className="empty-state">
        <Mail size={56} strokeWidth={1.5} />
        {selectedCount > 1 ? (
          <>
            <h2>{t('reader.selected', { count: selectedCount })}</h2>
            <p>{t('reader.selectedHint')}</p>
          </>
        ) : (
          <>
            <h2>{t('outbox.noneOpen')}</h2>
            <p>{t('reader.noneOpenHint')}</p>
          </>
        )}
      </div>
    )
  }

  // Kept oldest first; shown newest first when chosen
  const messages = open.messages
  const shown = newestFirst ? messages.slice().reverse() : messages
  const latest = messages[messages.length - 1]
  if (!latest) return null
  const latestBody = open.read[mailKey(latest)]?.body
  const list = listPostAddress(latestBody?.headers.listPost)
  const starred = messages.some((m) => m.flagged)
  const labels = [...new Set(messages.flatMap((m) => m.labels))]

  return (
    <div className="mail-reader">
      <header className="mail-reader-head">
        {!win && (
          <button
            className="icon-btn mail-reader-back"
            title={t('reader.backToList')}
            onClick={() => closeConversation(accountId)}
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <div className="mail-reader-subject">
          <h2>{latest.subject || t('message.noSubject')}</h2>
          {labels.map((l) => (
            <span key={l} className="mail-label">
              {ncTagNames.get(l) ?? labelName(l)}
            </span>
          ))}
        </div>
        <div className="mail-reader-actions">
          <button
            className="icon-btn"
            title={t('reader.replyKey')}
            onClick={() => (win && composeNextInWindow(), void reply(accountId, latest, 'reply'))}
          >
            <Reply size={18} />
          </button>
          <button
            className="icon-btn"
            title={t('reader.replyAllKey')}
            onClick={() => (win && composeNextInWindow(), void reply(accountId, latest, 'all'))}
          >
            <ReplyAll size={18} />
          </button>
          <button
            className="icon-btn"
            title={t('reader.forwardKey')}
            onClick={() => (win && composeNextInWindow(), void forward(accountId, [latest]))}
          >
            <Forward size={18} />
          </button>
          {talk && (
            <button
              className="icon-btn"
              title={t('discuss.title')}
              onClick={() => useMail.setState((st) => void (st.discuss = { accountId, messages }))}
            >
              <MessagesSquare size={18} />
            </button>
          )}
          <span className="mail-reader-sep" />
          <button
            className="icon-btn"
            title={t('list.archiveKey')}
            onClick={() => void archive(accountId, here(messages)).then(gone(here(messages)))}
          >
            <Archive size={18} />
          </button>
          <button
            className="icon-btn"
            title={t('list.deleteKey')}
            onClick={() => void deleteMessages(accountId, here(messages)).then(gone(here(messages)))}
          >
            <Trash2 size={18} />
          </button>
          <button
            className="icon-btn"
            title={t('reader.markUnreadKey')}
            onClick={() => void setSeen(accountId, here(messages), false)}
          >
            <MailOpen size={18} />
          </button>
          <button
            className={`icon-btn${starred ? ' active' : ''}`}
            title={starred ? t('reader.unstarKey') : t('list.starKey')}
            onClick={() => void setStarred(accountId, starred ? messages : [latest], !starred)}
          >
            <Star size={18} className={starred ? 'mail-star-on' : undefined} />
          </button>
          <button
            className="icon-btn"
            title={t('list.more')}
            onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
          >
            <MoreHorizontal size={18} />
          </button>
        </div>
      </header>
      <div className="mail-reader-scroll">
        {shown.map((m) => {
          const key = mailKey(m)
          return open.expanded.includes(key) ? (
            <MessageCard
              key={key}
              accountId={accountId}
              m={m}
              read={open.read[key]}
              onCollapse={messages.length > 1 ? () => ops.toggle(m) : undefined}
            />
          ) : (
            <button
              key={key}
              data-key={key}
              aria-expanded={false}
              className={`mail-collapsed${m.seen ? '' : ' unread'}`}
              onClick={() => ops.toggle(m)}
            >
              <span className="mail-collapsed-from">{shortName(m.from[0])}</span>
              <span className="mail-collapsed-preview">{m.preview || m.subject}</span>
              <span className="mail-collapsed-date">{fullDate(m.date)}</span>
            </button>
          )
        })}
      </div>
      {menu.state && (
        <MessageMenu
          accountId={accountId}
          anchor={menu.state.anchor}
          messages={[latest]}
          conversation={messages}
          listAddress={list}
          onClose={menu.close}
        />
      )}
    </div>
  )
}

/** The conversation's messages in the folder shown (the others, in Sent and elsewhere, stay) */
function messagesHere(accountId: string, messages: MailSummary[]): MailSummary[] {
  const here = messages.filter((m) => inPlace(accountId, m))
  return here.length ? here : messages.slice(-1)
}

function knownAddresses(accountId: string): Set<string> {
  const mine = (useMail.getState().accounts[accountId]?.accounts ?? []).flatMap((a) =>
    a.identities.map((i) => i.email)
  )
  return new Set(
    [
      ...contactsOf(accountId).contacts.flatMap((c) => c.emails.map((e) => e.value)),
      ...recentRecipients().map((a) => a.email),
      ...mine
    ].map((a) => a.toLowerCase())
  )
}

/** Their card: a server user's profile, or what your contacts say about an address */
async function openSender(accountId: string, email: string, name: string, el: Element): Promise<void> {
  const userId = await userOf(accountId, email)
  if (userId) openProfileCard(accountId, userId, name, el)
  else openContactCard(accountId, email, name, el)
}

function MessageCard({
  accountId,
  m,
  read,
  onCollapse
}: {
  accountId: string
  m: MailSummary
  read?: ReadMessage
  /** Collapses it back to a line, in a conversation of more than one message */
  onCollapse?: () => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const menu = useMenuState()
  const ops = useReaderOps(accountId)
  /** Every address and header shown */
  const [details, setDetails] = useState(false)
  const body = read?.body
  const folder = folderOfMessage(accountId, m)
  const from = m.from[0]
  // The earlier messages quoted at its end, folded away until asked for (unless Settings shows them)
  const [showQuoted, setShowQuoted] = useState(() => usePrefs.getState().mailQuotedText === 'shown')
  const html = body?.html
  const plain = body?.plain ?? false
  const quoted = useMemo(
    () => (html === undefined ? null : markQuoted(html, { plain, subject: m.subject })),
    [html, plain, m.subject]
  )
  // In a dark theme: adapted to it, or as it was sent (on white): as Settings says, unless changed here
  const dark = resolveTheme(usePrefs((s) => s.theme)).dark
  const sentBySetting = usePrefs((s) => s.mailDarkMail === 'sent')
  const [asSent, setAsSent] = useState<boolean | null>(null)
  const shownAsSent = asSent ?? sentBySetting
  return (
    <article className={`mail-message${onCollapse ? ' collapsible' : ''}`} data-key={mailKey(m)}>
      {/* A click on the bar (not on its buttons, nor selecting text) collapses the message, as in Gmail and
          Outlook; from the keyboard, its date */}
      <header
        className="mail-message-head"
        onClick={
          onCollapse
            ? (e) => collapsesOnClick(e.target, window.getSelection()?.toString() ?? '') && onCollapse()
            : undefined
        }
      >
        <SenderAvatar accountId={accountId} address={from} name={shortName(from) || '?'} size={36} />
        <div className="mail-message-who">
          <div className="mail-message-from">
            <button
              draggable={!!from}
              onDragStart={(e) =>
                from &&
                startDrag(e, { kind: 'person', accountId, name: from.name || from.email, email: from.email })
              }
              className="mail-from-name"
              title={from?.email}
              onClick={(e) =>
                from && void openSender(accountId, from.email, from.name ?? from.email, e.currentTarget)
              }
            >
              {from?.name || from?.email || t('reader.unknownSender')}
            </button>
            {from?.name && <span className="mail-from-address">{from.email}</span>}
          </div>
          <MessageRecipients m={m} body={body} open={details} onToggle={() => setDetails(!details)} />
        </div>
        {onCollapse ? (
          // The date is the bar's own button: the keyboard's way to collapse the message
          <button
            className="mail-message-date"
            title={t('mailFb.collapse')}
            aria-expanded
            onClick={(e) => {
              e.stopPropagation()
              const key = mailKey(m)
              onCollapse()
              // On to its line, to open it again or go on from there
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>(`.mail-collapsed[data-key="${CSS.escape(key)}"]`)?.focus()
              )
            }}
          >
            {fullDate(m.date)}
          </button>
        ) : (
          <span className="mail-message-date">{fullDate(m.date)}</span>
        )}
        {dark && body && !plain && (
          // Sun: show it as sent, on white; moon: adapt it to the dark theme again
          <button
            className={`icon-btn small mail-dark-toggle${shownAsSent ? ' active' : ''}`}
            title={shownAsSent ? t('mailRead.dark.adapt') : t('mailRead.dark.asSent')}
            aria-pressed={shownAsSent}
            onClick={() => setAsSent(!shownAsSent)}
          >
            {shownAsSent ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        )}
        <button
          className={`icon-btn small${m.flagged ? ' active' : ''}`}
          title={m.flagged ? t('list.unstar') : t('list.star')}
          onClick={() => void setStarred(accountId, [m], !m.flagged)}
        >
          <Star size={16} className={m.flagged ? 'mail-star-on' : undefined} />
        </button>
        <button
          className="icon-btn small"
          title={t('menu.reply')}
          onClick={() => void reply(accountId, m, 'reply')}
        >
          <Reply size={16} />
        </button>
        <button
          className="icon-btn small"
          title={t('list.more')}
          onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
        >
          <MoreHorizontal size={16} />
        </button>
      </header>
      {details && (
        <MessageDetails
          accountId={accountId}
          m={m}
          body={body}
          onOpenSender={(a, el) => void openSender(accountId, a.email, a.name ?? a.email, el)}
        />
      )}
      {m.draft && (
        <div className="mail-banner">
          <Pencil size={15} />
          <span>{t('reader.isDraft')}</span>
          <button className="btn btn-tertiary small" onClick={() => void editDraft(accountId, m)}>
            {t('reader.goOnWriting')}
          </button>
        </div>
      )}
      {read?.error ? (
        <div className={`mail-banner${read.offline ? '' : ' error'}`}>
          {read.offline && <CloudOff size={15} />}
          <span>{read.offline ? read.error : t('menu.sourceFailed', { error: read.error })}</span>
          <button className="btn btn-tertiary small" onClick={() => ops.load(m)}>
            {t('common:actions.tryAgain')}
          </button>
        </div>
      ) : !body ? (
        <div className="mail-message-loading">
          <div className="spinner small" />
        </div>
      ) : (
        <>
          <Banners accountId={accountId} m={m} body={body} junk={folder?.role === 'junk'} />
          <div className="mail-message-body">
            <MailFrame
              html={quoted?.html ?? body.html}
              plain={body.plain}
              showQuoted={showQuoted}
              asSent={shownAsSent}
              onLink={(href) => {
                const [to, query = ''] = href.slice(7).split('?')
                const params = new URLSearchParams(query)
                writeTo(
                  accountId,
                  parseAddresses(decodeURIComponent(to)),
                  params.get('subject') ?? '',
                  params.get('body') ?? ''
                )
              }}
            />
            {quoted?.found && (
              <button
                className="mail-quoted-toggle"
                aria-expanded={showQuoted}
                onClick={() => setShowQuoted(!showQuoted)}
              >
                <MoreHorizontal size={14} />
                {showQuoted ? t('mailFb.hideQuoted') : t('mailFb.showQuoted')}
              </button>
            )}
          </div>
          <Attachments accountId={accountId} body={body} />
        </>
      )}
      {menu.state && (
        <MessageMenu
          accountId={accountId}
          anchor={menu.state.anchor}
          messages={[m]}
          listAddress={listPostAddress(body?.headers.listPost)}
          onClose={menu.close}
        />
      )}
    </article>
  )
}

function Banners({
  accountId,
  m,
  body,
  junk
}: {
  accountId: string
  m: MailSummary
  body: MailBody
  junk: boolean
}) {
  const { t } = useTranslation('mail')
  const ops = useReaderOps(accountId)
  const receipts = usePrefs((s) => s.mailReceipts)
  const [busy, setBusy] = useState(false)
  const from = m.from[0]
  const warnings = senderWarnings(from, body.replyTo, body.headers, knownAddresses(accountId))
  const receiptTo =
    receipts === 'ask' && !m.mdnSent && !junk && !m.draft ? receiptAddress(body.headers, from) : null
  const unsub = junk ? null : parseUnsubscribe(body.headers.listUnsubscribe, body.headers.listUnsubscribePost)
  const domain = from?.email.split('@')[1]

  const unsubscribe = (): void => {
    if (!unsub) return
    const how = unsub.oneClick
      ? t('unsubscribe.oneClick')
      : unsub.mail
        ? t('unsubscribe.byMail', { subject: unsub.mail.subject, to: unsub.mail.to })
        : t('unsubscribe.web')
    setApp({
      modal: {
        type: 'confirm',
        title: t('unsubscribe.title', {
          list: body.headers.listId?.replace(/^.*<|>.*$/g, '') || shortName(from)
        }),
        body: how,
        confirmLabel: t('unsubscribe.confirm'),
        onConfirm: () => {
          const run = async (): Promise<void> => {
            if (unsub.oneClick) await window.hubbub.mail.unsubscribe(unsub.oneClick)
            else if (unsub.mail) await unsubscribeByMail(accountId, m, unsub.mail)
            else if (unsub.web) {
              await window.hubbub.app.openExternal(unsub.web)
              return
            }
            showToast(t('unsubscribe.done'))
          }
          run().catch((err) => showToast(t('unsubscribe.failed', { error: errorText(err) }), 'error'))
        }
      }
    })
  }

  return (
    <>
      <SecurityBanners accountId={accountId} m={m} body={body} />
      {warnings.map((w) => (
        <div key={w.kind} className="mail-banner warning">
          <ShieldAlert size={15} />
          <span>{w.text}</span>
        </div>
      ))}
      {body.remoteContent > 0 && (
        <div className="mail-banner">
          <Image size={15} />
          <span>{t('banner.pictures')}</span>
          <button className="btn btn-tertiary small" onClick={() => ops.allowImages(m)}>
            {t('banner.showPictures')}
          </button>
          {!junk && !warnings.some((w) => w.kind === 'auth') && from && (
            <>
              <button className="btn btn-tertiary small" onClick={() => ops.allowImages(m, 'sender')}>
                {t('banner.alwaysFrom', { from: from.email })}
              </button>
              {domain && (
                <button className="btn btn-tertiary small" onClick={() => ops.allowImages(m, 'domain')}>
                  {t('banner.alwaysFrom', { from: domain })}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {receiptTo && (
        <div className="mail-banner">
          <MailOpen size={15} />
          <span>{t('banner.receiptAsked', { name: shortName(from) })}</span>
          <button
            className="btn btn-tertiary small"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void sendReceipt(accountId, m).finally(() => setBusy(false))
            }}
          >
            {t('banner.sendReceipt')}
          </button>
          <button className="btn btn-tertiary small" onClick={() => void declineReceipt(accountId, m)}>
            {t('outbox.dontSend')}
          </button>
        </div>
      )}
      {unsub && (
        <div className="mail-banner subtle">
          <MailX size={15} />
          <span>{t('banner.mailingList')}</span>
          <button className="btn btn-tertiary small" onClick={unsubscribe}>
            {t('unsubscribe.confirm')}
          </button>
        </div>
      )}
      <CalendarCards accountId={accountId} m={m} body={body} />
    </>
  )
}

const PROTOCOL = { pgp: 'OpenPGP', smime: 'S/MIME' }

/** Whether the message was signed and encrypted, and what came of opening and checking it */
function SecurityBanners({ accountId, m, body }: { accountId: string; m: MailSummary; body: MailBody }) {
  const { t } = useTranslation('mail')
  const ops = useReaderOps(accountId)
  const [busy, setBusy] = useState(false)
  const sec = body.security
  const from = m.from[0]?.email ?? ''
  const keep = (fn: () => Promise<void>, done: string): void => {
    setBusy(true)
    fn().then(
      () => {
        showToast(done)
        ops.load(m)
      },
      (err) => showToast(errorText(err), 'error')
    )
    setBusy(false)
  }
  const enc = sec?.encryption
  const sig = sec?.signature
  return (
    <>
      {enc && (
        <div
          className={`mail-banner security ${enc.status !== 'decrypted' ? 'error' : enc.authenticated === false ? 'warning' : 'ok'}`}
        >
          {enc.status === 'decrypted' ? <Lock size={15} /> : <LockOpen size={15} />}
          <span>
            <b>{t('security.encrypted', { protocol: PROTOCOL[enc.protocol] })}</b> {enc.message}
          </span>
          {enc.status === 'locked' && enc.lockedKeys?.[0] && (
            <button
              className="btn btn-tertiary small"
              onClick={() => {
                const k = enc.lockedKeys![0]
                void askPassphrase(k.id, k.label).then((ok) => ok && ops.load(m))
              }}
            >
              {t('security.enterPassphrase')}
            </button>
          )}
        </div>
      )}
      {sig && (
        <div
          className={`mail-banner security ${sig.status === 'valid' ? 'ok' : sig.status === 'invalid' ? 'error' : 'warning'}`}
        >
          {sig.status === 'valid' ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
          <span>
            <b>
              {sig.status === 'valid'
                ? t('security.signedBy', {
                    name: sig.signer?.name || sig.signer?.email || t('security.theSender'),
                    protocol: PROTOCOL[sig.protocol]
                  })
                : sig.status === 'invalid'
                  ? t('security.invalid', { protocol: PROTOCOL[sig.protocol] })
                  : sig.status === 'unknown-key'
                    ? t('security.unknownKey', { protocol: PROTOCOL[sig.protocol] })
                    : t('security.notVerified', { protocol: PROTOCOL[sig.protocol] })}
            </b>{' '}
            {sig.message}
          </span>
          {sig.protocol === 'smime' &&
            sig.signerData &&
            (sig.status === 'untrusted' || sig.status === 'unknown-key') &&
            !!from && (
              <button
                className="btn btn-tertiary small"
                disabled={busy}
                title={t('security.trustTitle', { from })}
                onClick={() =>
                  keep(
                    () => window.hubbub.mailKeys.keepSigner(sig.signerData as string, from),
                    t('security.certificateKept')
                  )
                }
              >
                {t('security.trust')}
              </button>
            )}
        </div>
      )}
      {body.autocrypt && (
        <div className="mail-banner subtle">
          <KeyRound size={15} />
          <span>
            {t('security.autocrypt', {
              name: shortName(m.from[0]),
              fingerprint: body.autocrypt.fingerprint.slice(-16),
              email: body.autocrypt.email
            })}
          </span>
          <button
            className="btn btn-tertiary small"
            disabled={busy}
            onClick={() =>
              keep(
                () => window.hubbub.mailKeys.keepAutocrypt(accountId, backendOf(accountId).source(m)),
                t('security.keyKept')
              )
            }
          >
            {t('security.keepKey')}
          </button>
        </div>
      )}
    </>
  )
}

const ANSWERS = [
  { answer: 'ACCEPTED', labelKey: 'common:actions.yes', className: 'ans-yes' },
  { answer: 'TENTATIVE', labelKey: 'invite.maybe', className: 'ans-maybe' },
  { answer: 'DECLINED', labelKey: 'common:actions.no', className: 'ans-no' }
] as const satisfies readonly { answer: Answer; labelKey: string; className: string }[]

/** How many of a mail's calendar files show before "N more invitations in this mail" */
const CARDS_SHOWN = 2

/** Every event in the mail's calendar parts (also in forwarded messages): a card each, the first two shown */
function CalendarCards({ accountId, m, body }: { accountId: string; m: MailSummary; body: MailBody }) {
  const { t } = useTranslation('mail')
  const items = useMemo(() => calendarItems(body.calendar), [body.calendar])
  const [all, setAll] = useState(false)
  if (!items.length) return null
  const shown = all ? items : items.slice(0, CARDS_SHOWN)
  return (
    <>
      {shown.map((item, i) => (
        <Invitation key={`${item.uid}/${i}`} accountId={accountId} m={m} item={item} headers={body.headers} />
      ))}
      {items.length > CARDS_SHOWN && (
        <button className="mail-invite-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all
            ? t('mailFb.calendar.fewer')
            : t('mailFb.calendar.more', { count: items.length - CARDS_SHOWN })}
        </button>
      )}
    </>
  )
}

function Invitation({
  accountId,
  m,
  item,
  headers
}: {
  accountId: string
  m: MailSummary
  item: MailCalendarItem
  headers: MailBody['headers']
}) {
  const { t } = useTranslation(['mail', 'common'])
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const access = calendarAccess(accountId)
  const [busy, setBusy] = useState(false)
  // The calendar to add it to (the default for new events until another is chosen), and what came of it
  const [target, setTarget] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<string | null>(null)
  const ics = item.ics
  const glance = invitationGlance(ics)
  // When it is, as the calendar will have it: the event's own time in its zone, a series' next time
  const when = useMemo(() => eventWhen(ics), [ics])
  const summary = glance.summary
  // The event in the calendar, to answer there and for its date when the mail has none (or a placeholder)
  const event = useCalendar((st) => {
    if (!glance.uid) return null
    const a = st.accounts[accountId]
    return (
      [a?.invitations, a?.upcoming, a?.view]
        .flatMap((set) => eventsOf(set ?? null))
        .find((e) => e.uid === glance.uid) ?? null
    )
  })
  const known = when || glance.start != null ? null : (event?.start ?? null)
  const startMs = when?.start ?? glance.start ?? known
  const whenText = !startMs
    ? ''
    : when?.allDay
      ? new Date(startMs).toLocaleDateString(dateLocale(), { dateStyle: 'medium' })
      : fullDate(startMs)
  const method = item.method
  // A change or cancellation of a meeting in the calendar that hasn't been made: offered here. Hubbub
  // makes it by itself only when the mail provably comes from the organizer (see mail-invitations.ts)
  const [pending, setPending] = useState<{ change: 'update' | 'cancel'; organizer: string } | null>(null)
  const [looked, setLooked] = useState(0)
  const eventStatus = event?.status
  useEffect(() => {
    let live = true
    setPending(null)
    if (!mayAnswer(access) || (method !== 'REQUEST' && method !== 'CANCEL')) return
    void mailChangePending(accountId, ics, method)
      .then((p) => live && setPending(p))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [accountId, ics, method, access, eventStatus, looked])
  const doubt = pending
    ? organizerDoubt(
        pending.organizer,
        { from: m.from.map((f) => f.email), sender: headers.sender },
        headers.authenticationResults
      )
    : null
  const applyChange = async (): Promise<void> => {
    setBusy(true)
    const r = await applyMailChange(
      accountId,
      ics,
      method,
      [...m.to, ...m.cc].map((a) => a.email)
    )
    setBusy(false)
    showToast(r.text, r.done ? 'info' : 'error')
    setLooked((n) => n + 1)
  }
  // The calendars to choose from, read once when the mail offers to add something
  const addable = mayAnswer(access) && !!item.uid && method !== 'CANCEL' && method !== 'REPLY'
  useEffect(() => {
    if (addable && !calendars) void refreshCalendars(accountId)
  }, [addable, calendars, accountId])
  const targets = addTargets(accountId)
  const chosen = target ?? targets.preferred
  const add = async (): Promise<void> => {
    setBusy(true)
    try {
      if (!calendars) await refreshCalendars(accountId)
      const into = target ?? addTargets(accountId).preferred
      if (!into) throw new Error(t('invite.noCalendar'))
      // Added as it is, also when you aren't invited: you asked for it. Nobody is told.
      const r = await addMailEvent(accountId, into, item)
      const said = t(`mailFb.calendar.${r.result}`, { calendar: r.calendar })
      setOutcome(said)
      showToast(said)
    } catch (err) {
      showToast(t('mailFb.calendar.failed', { error: errorText(err) }), 'error')
    }
    setBusy(false)
  }
  // Answered here when you're among the invitees of someone else's meeting that's still on
  const canAnswer =
    mayAnswer(access) &&
    method === 'REQUEST' &&
    !!event &&
    event.status !== 'CANCELLED' &&
    !event.organizer?.isMe &&
    event.attendees.some((p) => p.isMe)
  const answer = async (a: Answer): Promise<void> => {
    if (!event) return
    setBusy(true)
    const done = await answerInvitation(accountId, event, a)
    setBusy(false)
    if (!done || !trashesInvitation(usePrefs.getState().mailInviteTrash, a)) return
    // The answer's toast, said again with the move and its Undo (offline, both are done when back)
    const text = useApp.getState().toast?.text ?? t('invite.answered')
    const note = translate('notices:events.offlineNote')
    const said = done.queued && text.endsWith(note) ? text.slice(0, -note.length) : text
    const answered = said.replace(/\.$/, '')
    await trashAnsweredInvitation(
      accountId,
      m,
      done.queued ? t('invite.trashedOffline', { said: answered }) : t('invite.trashed', { said: answered })
    )
  }
  return (
    <>
      {pending && (
        <div className={`mail-banner invite-change${doubt ? ' warning' : ''}`}>
          {doubt ? <ShieldAlert size={15} /> : <CalendarDays size={15} />}
          <span>
            {doubt
              ? t(pending.change === 'cancel' ? 'invite.cancelsDoubt' : 'invite.changesDoubt', {
                  organizer: pending.organizer,
                  doubt
                })
              : t(pending.change === 'cancel' ? 'invite.cancels' : 'invite.changes')}
          </span>
          <button className="btn btn-tertiary small" disabled={busy} onClick={() => void applyChange()}>
            {t('invite.apply')}
          </button>
        </div>
      )}
      <div className="mail-banner invite">
        <CalendarDays size={15} />
        <span>
          <Trans
            t={t}
            i18nKey={
              method === 'CANCEL'
                ? 'invite.cancelled'
                : method === 'REPLY'
                  ? 'invite.reply'
                  : 'invite.invitation'
            }
            values={{ summary: summary || t('invite.anEvent') }}
            components={{ b: <b /> }}
          />
          {whenText
            ? ` · ${when?.repeats ? t('openwith.calendar.repeats', { when: whenText }) : whenText}`
            : ''}
        </span>
        {access !== 'off' && (
          <button
            className="btn btn-tertiary small"
            onClick={() => {
              setApp((s) => void (s.activeAccountId = accountId))
              void openMailEvent(accountId, glance.uid, startMs)
            }}
          >
            {t('invite.openCalendar')}
          </button>
        )}
        {canAnswer ? (
          <div className="event-rsvp mail-rsvp" role="radiogroup" aria-label={t('invite.yourAnswer')}>
            {ANSWERS.map((c) => (
              <button
                key={c.answer}
                role="radio"
                aria-checked={event.myAnswer === c.answer}
                className={event.myAnswer === c.answer ? `on ${c.className}` : undefined}
                disabled={busy}
                onClick={() => void answer(c.answer)}
              >
                {t(c.labelKey)}
              </button>
            ))}
          </div>
        ) : (
          addable &&
          !event && (
            <span className="mail-invite-add">
              <button className="btn btn-tertiary small" disabled={busy} onClick={() => void add()}>
                {t('invite.add')}
              </button>
              {targets.calendars.length > 1 && (
                <select
                  className="mail-invite-calendar"
                  aria-label={t('mailFb.calendar.which')}
                  title={t('mailFb.calendar.which')}
                  value={chosen}
                  disabled={busy}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {targets.calendars.map((c) => (
                    <option key={c.href} value={c.href}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </span>
          )
        )}
        {outcome ? (
          <span className="mail-invite-outcome" role="status">
            {outcome}
          </span>
        ) : (
          addable &&
          !!event &&
          !canAnswer && <span className="mail-invite-outcome">{t('mailFb.calendar.inCalendar')}</span>
        )}
      </div>
    </>
  )
}

/** A public key or certificate someone sent */
const isKeyFile = (a: MailAttachment): boolean =>
  /^application\/(pgp-keys|x-x509-ca-cert|pkix-cert|x-pem-file)/i.test(a.type) ||
  /\.(asc|pub|cer|crt)$/i.test(a.name)

/** Read offline, an attachment not kept on this computer says so (true) */
const notKept = (a: MailAttachment): boolean => {
  if (a.notKept) showToast(t('mail:attachments.notKept', { name: a.name }))
  return !!a.notKept
}

function Attachments({ accountId, body }: { accountId: string; body: MailBody }) {
  const { t } = useTranslation(['mail', 'common'])
  const list = body.attachments.filter((a) => !a.inline)
  const filesOn = useApp((s) => !!s.accounts[accountId])
  // "Open": in Hubbub, in the default app, or with another app on this computer
  const openMenu = useMenuState<MailAttachment>()
  if (!list.length) return null
  const preview = async (a: MailAttachment): Promise<void> => {
    if (notKept(a)) return
    try {
      if (a.type.startsWith('image/') && !/svg/.test(a.type)) {
        const data = await window.hubbub.mail.attachment(body.key, a.id, 'data')
        const url = URL.createObjectURL(new Blob([data as BlobPart], { type: a.type }))
        setApp({ modal: { type: 'image', src: url, name: a.name } })
      } else await window.hubbub.mail.openAttachment(body.key, a.id)
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  const addKey = async (a: MailAttachment): Promise<void> => {
    if (notKept(a)) return
    try {
      const data = await window.hubbub.mail.attachment(body.key, a.id, 'data')
      // Other people's keys only: your own are added in Settings
      const r = await window.hubbub.mailKeys.import([{ name: a.name, data }], undefined, [])
      if (r.imported.length)
        showToast(
          t('attachments.keysAdded', { keys: r.imported.map((i) => i.emails[0] ?? i.name).join(', ') })
        )
      else showToast(r.errors[0] ?? t('attachments.noKey'), 'error')
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  const download = async (a: MailAttachment): Promise<void> => {
    if (notKept(a)) return
    try {
      await window.hubbub.mail.attachment(body.key, a.id, 'downloads')
      showToast(t('attachments.savedInDownloads', { name: a.name }))
    } catch (err) {
      showToast(t('attachments.saveFailed', { name: a.name, error: errorText(err) }), 'error')
    }
  }
  const toNextcloud = (items: MailAttachment[]): void => {
    if (items.some(notKept)) return
    setApp({
      modal: {
        type: 'pick-folder',
        accountId,
        title:
          items.length === 1
            ? t('attachments.saveOneInNextcloud', { name: items[0].name })
            : t('attachments.saveManyInNextcloud', { count: items.length }),
        confirmLabel: t('attachments.saveHere'),
        start: '/',
        onPick: async (folder) => {
          try {
            for (const a of items) await window.hubbub.mail.saveToNextcloud(accountId, body.key, a.id, folder)
            showToast(
              items.length === 1
                ? t('attachments.oneSavedInFiles', { name: items[0].name })
                : t('attachments.manySavedInFiles', { count: items.length })
            )
          } catch (err) {
            showToast(t('menu.saveFailed', { error: errorText(err) }), 'error')
            return false
          }
        }
      }
    })
  }
  return (
    <div className="mail-attachments">
      <div className="mail-attachments-head">
        {t('message.attachments', { count: list.length })}
        {list.length > 1 && (
          <>
            <button className="link-btn" onClick={() => void Promise.all(list.map(download))}>
              {t('attachments.saveAll')}
            </button>
            {filesOn && (
              <button className="link-btn" onClick={() => toNextcloud(list)}>
                {t('attachments.saveAllInNextcloud')}
              </button>
            )}
          </>
        )}
      </div>
      <div className="mail-attachment-list">
        {list.map((a) => (
          <div
            key={a.id}
            className={`mail-attachment${a.notKept ? ' not-kept' : ''}`}
            title={a.notKept ? t('attachments.notKeptTitle') : undefined}
          >
            <button
              className="mail-attachment-open"
              title={t('attachments.open', { name: a.name })}
              onClick={(e) =>
                // A calendar file: where to open it is asked (Hubbub's calendar or the computer's app)
                isCalendarFile(a)
                  ? !notKept(a) && openMenu.open(anchorFrom(e.currentTarget), a)
                  : void preview(a)
              }
            >
              {a.type.startsWith('image/') ? <Image size={18} /> : <FileText size={18} />}
              <span className="mail-attachment-name">{a.name}</span>
              <span className="mail-attachment-size">{formatBytes(a.size)}</span>
            </button>
            {isKeyFile(a) && (
              <button
                className="icon-btn small"
                title={t('attachments.addKey')}
                onClick={() => void addKey(a)}
              >
                <KeyRound size={15} />
              </button>
            )}
            <button
              className="icon-btn small"
              title={t('attachments.saveInDownloads')}
              onClick={() => void download(a)}
            >
              <Download size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('attachments.saveInNextcloud')}
              onClick={() => toNextcloud([a])}
            >
              <FolderUp size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('common:actions.open')}
              aria-haspopup={hasOpenChoice(a) ? 'menu' : undefined}
              onClick={(e) =>
                !notKept(a) &&
                (hasOpenChoice(a)
                  ? openMenu.open(anchorFrom(e.currentTarget, 'right'), a)
                  : void window.hubbub.mail
                      .openAttachment(body.key, a.id)
                      .catch((err) => showToast(errorText(err), 'error')))
              }
            >
              <ExternalLink size={15} />
            </button>
          </div>
        ))}
      </div>
      {openMenu.state && (
        <AttachmentOpenMenu
          accountId={accountId}
          bodyKey={body.key}
          attachment={openMenu.state.data}
          anchor={openMenu.state.anchor}
          onPreview={() => void preview(openMenu.state!.data)}
          onClose={openMenu.close}
        />
      )}
    </div>
  )
}
