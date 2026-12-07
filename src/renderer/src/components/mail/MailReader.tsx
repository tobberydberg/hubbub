import { useEffect, useState } from 'react'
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
  Trash2
} from 'lucide-react'
import type { MailAttachment, MailBody, MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { splitIcs } from '@renderer/lib/ics-import'
import type { Answer } from '@renderer/lib/caldav'
import { invitationGlance, trashesInvitation } from '@renderer/lib/invitations'
import { startDrag } from '@renderer/lib/drag'
import { listPostAddress, parseAddresses, shortName } from '@renderer/lib/mail-compose'
import { labelName } from '@renderer/lib/mail-folders'
import { mailKey } from '@renderer/lib/mail-threads'
import { organizerDoubt, parseUnsubscribe, receiptAddress, senderWarnings } from '@renderer/lib/mail-trust'
import { formatBytes } from '@renderer/lib/messages'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { eventsOf, useCalendar } from '@renderer/store/calendar'
import { contactsOf } from '@renderer/store/contacts'
import { useMail, type ReadMessage } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { calendarAccess, mayAnswer } from '@renderer/sync/calendar-access'
import { answerInvitation } from '@renderer/sync/calendar-edit'
import { importEvents } from '@renderer/sync/calendar-io'
import { refreshCalendars, setCalendarDate, showCalendar } from '@renderer/sync/calendar'
import { applyMailChange, mailChangePending } from '@renderer/sync/mail-invitations'
import {
  allowImages,
  archive,
  backendOf,
  closeConversation,
  declineReceipt,
  deleteMessages,
  editDraft,
  folderOfMessage,
  forward,
  loadBody,
  recentRecipients,
  reply,
  sendReceipt,
  setSeen,
  setStarred,
  toggleExpanded,
  trashAnsweredInvitation,
  unsubscribeByMail,
  writeTo
} from '@renderer/sync/mail'
import { Avatar } from '../common/Avatar'
import { openContactCard, openProfileCard } from '../common/ProfileCard'
import { userOf } from '@renderer/sync/person'
import { askPassphrase } from '@renderer/sync/passphrase'
import { anchorFrom, useMenuState } from '../common/Menu'
import { MessageMenu } from './MailMenus'
import { MailFrame } from './MailFrame'
import { dateLocale } from '@renderer/lib/locale'

// The conversation open: its subject and what can be done with it, then its messages, oldest first: the
// newest and the unread ones in full, the others as a line to open. Above a message's text, Mail says
// what it noticed (a sender it can't confirm, pictures it didn't load, a read receipt asked for, a
// mailing list to leave, an invitation).

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const fullDate = (ms: number): string =>
  new Date(ms).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })

export function MailReader({ accountId }: { accountId: string }) {
  const open = useMail((s) => s.accounts[accountId]?.open)
  const selectedCount = useMail((s) => s.accounts[accountId]?.selected.length ?? 0)
  const menu = useMenuState()

  if (!open) {
    return (
      <div className="empty-state">
        <Mail size={56} strokeWidth={1.5} />
        {selectedCount > 1 ? (
          <>
            <h2>{selectedCount} conversations selected</h2>
            <p>Use the buttons above the list, or right-click, for what to do with them.</p>
          </>
        ) : (
          <>
            <h2>No message open</h2>
            <p>Choose a message on the left. Press ? for Mail’s keys.</p>
          </>
        )}
      </div>
    )
  }

  const messages = open.messages
  const latest = messages[messages.length - 1]
  if (!latest) return null
  const latestBody = open.read[mailKey(latest)]?.body
  const list = listPostAddress(latestBody?.headers.listPost)
  const starred = messages.some((m) => m.flagged)
  const labels = [...new Set(messages.flatMap((m) => m.labels))]

  return (
    <div className="mail-reader">
      <header className="mail-reader-head">
        <button
          className="icon-btn mail-reader-back"
          title="Back to the list"
          onClick={() => closeConversation(accountId)}
        >
          <ArrowLeft size={18} />
        </button>
        <div className="mail-reader-subject">
          <h2>{latest.subject || '(no subject)'}</h2>
          {labels.map((l) => (
            <span key={l} className="mail-label">
              {ncTagNames.get(l) ?? labelName(l)}
            </span>
          ))}
        </div>
        <div className="mail-reader-actions">
          <button
            className="icon-btn"
            title="Reply (R)"
            onClick={() => void reply(accountId, latest, 'reply')}
          >
            <Reply size={18} />
          </button>
          <button
            className="icon-btn"
            title="Reply all (A)"
            onClick={() => void reply(accountId, latest, 'all')}
          >
            <ReplyAll size={18} />
          </button>
          <button className="icon-btn" title="Forward (F)" onClick={() => void forward(accountId, [latest])}>
            <Forward size={18} />
          </button>
          <button
            className="icon-btn"
            title="Discuss in chat"
            onClick={() => useMail.setState((st) => void (st.discuss = { accountId, messages }))}
          >
            <MessagesSquare size={18} />
          </button>
          <span className="mail-reader-sep" />
          <button
            className="icon-btn"
            title="Archive (E)"
            onClick={() => void archive(accountId, messagesHere(accountId, messages))}
          >
            <Archive size={18} />
          </button>
          <button
            className="icon-btn"
            title="Delete (#)"
            onClick={() => void deleteMessages(accountId, messagesHere(accountId, messages))}
          >
            <Trash2 size={18} />
          </button>
          <button
            className="icon-btn"
            title="Mark as unread (U)"
            onClick={() => void setSeen(accountId, messagesHere(accountId, messages), false)}
          >
            <MailOpen size={18} />
          </button>
          <button
            className={`icon-btn${starred ? ' active' : ''}`}
            title={starred ? 'Unstar (S)' : 'Star (S)'}
            onClick={() => void setStarred(accountId, starred ? messages : [latest], !starred)}
          >
            <Star size={18} className={starred ? 'mail-star-on' : undefined} />
          </button>
          <button
            className="icon-btn"
            title="More"
            onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
          >
            <MoreHorizontal size={18} />
          </button>
        </div>
      </header>
      <div className="mail-reader-scroll">
        {messages.map((m) => {
          const key = mailKey(m)
          return open.expanded.includes(key) ? (
            <MessageCard key={key} accountId={accountId} m={m} read={open.read[key]} />
          ) : (
            <button
              key={key}
              className={`mail-collapsed${m.seen ? '' : ' unread'}`}
              onClick={() => toggleExpanded(accountId, m)}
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
          listAddress={list}
          onClose={menu.close}
        />
      )}
    </div>
  )
}

/** The conversation's messages in the folder shown (the others, in Sent and elsewhere, stay) */
function messagesHere(accountId: string, messages: MailSummary[]): MailSummary[] {
  const place = useMail.getState().accounts[accountId]?.place
  const here = messages.filter((m) => place?.kind === 'folder' && m.folder === place.folder)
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

function MessageCard({ accountId, m, read }: { accountId: string; m: MailSummary; read?: ReadMessage }) {
  const menu = useMenuState()
  const body = read?.body
  const folder = folderOfMessage(accountId, m)
  const from = m.from[0]
  const recipients = [...m.to, ...m.cc]
  return (
    <article className="mail-message">
      <header className="mail-message-head">
        <Avatar accountId={accountId} name={shortName(from) || '?'} size={36} />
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
              {from?.name || from?.email || '(unknown sender)'}
            </button>
            {from?.name && <span className="mail-from-address">{from.email}</span>}
          </div>
          <div className="mail-message-to" title={recipients.map((a) => a.email).join(', ')}>
            to {recipients.map(shortName).join(', ') || '(nobody)'}
            {body?.bcc.length ? `, bcc ${body.bcc.map(shortName).join(', ')}` : ''}
          </div>
        </div>
        <span className="mail-message-date">{fullDate(m.date)}</span>
        <button
          className={`icon-btn small${m.flagged ? ' active' : ''}`}
          title={m.flagged ? 'Unstar' : 'Star'}
          onClick={() => void setStarred(accountId, [m], !m.flagged)}
        >
          <Star size={16} className={m.flagged ? 'mail-star-on' : undefined} />
        </button>
        <button className="icon-btn small" title="Reply" onClick={() => void reply(accountId, m, 'reply')}>
          <Reply size={16} />
        </button>
        <button
          className="icon-btn small"
          title="More"
          onClick={(e) => menu.open(anchorFrom(e.currentTarget, 'right'), true)}
        >
          <MoreHorizontal size={16} />
        </button>
      </header>
      {m.draft && (
        <div className="mail-banner">
          <Pencil size={15} />
          <span>This is a draft.</span>
          <button className="btn btn-tertiary small" onClick={() => void editDraft(accountId, m)}>
            Go on writing
          </button>
        </div>
      )}
      {read?.error ? (
        <div className={`mail-banner${read.offline ? '' : ' error'}`}>
          {read.offline && <CloudOff size={15} />}
          <span>{read.offline ? read.error : `The message couldn’t be read: ${read.error}`}</span>
          <button className="btn btn-tertiary small" onClick={() => void loadBody(accountId, m)}>
            Try again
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
              html={body.html}
              plain={body.plain}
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
      ? 'Mail tells the list that you leave it.'
      : unsub.mail
        ? `Mail sends “${unsub.mail.subject}” to ${unsub.mail.to}.`
        : 'The list’s page opens in your browser.'
    setApp({
      modal: {
        type: 'confirm',
        title: `Unsubscribe from ${body.headers.listId?.replace(/^.*<|>.*$/g, '') || shortName(from)}?`,
        body: how,
        confirmLabel: 'Unsubscribe',
        onConfirm: () => {
          const run = async (): Promise<void> => {
            if (unsub.oneClick) await window.hubbub.mail.unsubscribe(unsub.oneClick)
            else if (unsub.mail) await unsubscribeByMail(accountId, m, unsub.mail)
            else if (unsub.web) {
              await window.hubbub.app.openExternal(unsub.web)
              return
            }
            showToast('Unsubscribed')
          }
          run().catch((err) => showToast(`Couldn’t unsubscribe: ${errorText(err)}`, 'error'))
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
          <span>Pictures from the internet aren’t shown, so the sender can’t see that you opened this.</span>
          <button className="btn btn-tertiary small" onClick={() => allowImages(accountId, m)}>
            Show pictures
          </button>
          {!junk && !warnings.some((w) => w.kind === 'auth') && from && (
            <>
              <button className="btn btn-tertiary small" onClick={() => allowImages(accountId, m, 'sender')}>
                Always from {from.email}
              </button>
              {domain && (
                <button
                  className="btn btn-tertiary small"
                  onClick={() => allowImages(accountId, m, 'domain')}
                >
                  Always from {domain}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {receiptTo && (
        <div className="mail-banner">
          <MailOpen size={15} />
          <span>{shortName(from)} asks to be told when you read this.</span>
          <button
            className="btn btn-tertiary small"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void sendReceipt(accountId, m).finally(() => setBusy(false))
            }}
          >
            Send a read receipt
          </button>
          <button className="btn btn-tertiary small" onClick={() => void declineReceipt(accountId, m)}>
            Don’t send
          </button>
        </div>
      )}
      {unsub && (
        <div className="mail-banner subtle">
          <MailX size={15} />
          <span>From a mailing list.</span>
          <button className="btn btn-tertiary small" onClick={unsubscribe}>
            Unsubscribe
          </button>
        </div>
      )}
      {body.calendar.length > 0 && (
        <Invitation accountId={accountId} m={m} calendar={body.calendar} headers={body.headers} />
      )}
    </>
  )
}

const PROTOCOL = { pgp: 'OpenPGP', smime: 'S/MIME' }

/** Whether the message was signed and encrypted, and what came of opening and checking it */
function SecurityBanners({ accountId, m, body }: { accountId: string; m: MailSummary; body: MailBody }) {
  const [busy, setBusy] = useState(false)
  const sec = body.security
  const from = m.from[0]?.email ?? ''
  const keep = (fn: () => Promise<void>, done: string): void => {
    setBusy(true)
    fn().then(
      () => {
        showToast(done)
        void loadBody(accountId, m)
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
            <b>Encrypted ({PROTOCOL[enc.protocol]}).</b> {enc.message}
          </span>
          {enc.status === 'locked' && enc.lockedKeys?.[0] && (
            <button
              className="btn btn-tertiary small"
              onClick={() => {
                const k = enc.lockedKeys![0]
                void askPassphrase(k.id, k.label).then((ok) => ok && void loadBody(accountId, m))
              }}
            >
              Enter the passphrase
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
                ? `Signed by ${sig.signer?.name || sig.signer?.email || 'the sender'}`
                : sig.status === 'invalid'
                  ? 'The signature doesn’t match'
                  : sig.status === 'unknown-key'
                    ? 'Signed, but it can’t be checked'
                    : 'Signed, not verified'}{' '}
              ({PROTOCOL[sig.protocol]}).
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
                title={`Trust this certificate for ${from} from now on`}
                onClick={() =>
                  keep(
                    () => window.hubbub.mailKeys.keepSigner(sig.signerData as string, from),
                    'Certificate kept'
                  )
                }
              >
                Trust this certificate
              </button>
            )}
        </div>
      )}
      {body.autocrypt && (
        <div className="mail-banner subtle">
          <KeyRound size={15} />
          <span>
            {shortName(m.from[0])} offers an OpenPGP key (…{body.autocrypt.fingerprint.slice(-16)}) to encrypt
            mail to {body.autocrypt.email}.
          </span>
          <button
            className="btn btn-tertiary small"
            disabled={busy}
            onClick={() =>
              keep(
                () => window.hubbub.mailKeys.keepAutocrypt(accountId, backendOf(accountId).source(m)),
                'Key kept'
              )
            }
          >
            Keep the key
          </button>
        </div>
      )}
    </>
  )
}

const ANSWERS: { answer: Answer; label: string; className: string }[] = [
  { answer: 'ACCEPTED', label: 'Yes', className: 'ans-yes' },
  { answer: 'TENTATIVE', label: 'Maybe', className: 'ans-maybe' },
  { answer: 'DECLINED', label: 'No', className: 'ans-no' }
]

function Invitation({
  accountId,
  m,
  calendar,
  headers
}: {
  accountId: string
  m: MailSummary
  calendar: MailBody['calendar']
  headers: MailBody['headers']
}) {
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const access = calendarAccess(accountId)
  const [busy, setBusy] = useState(false)
  const ics = calendar[0].ics
  const glance = invitationGlance(ics)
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
  const known = glance.start == null ? (event?.start ?? null) : null
  const startMs = glance.start ?? known
  const method = calendar[0].method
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
  const add = async (): Promise<void> => {
    setBusy(true)
    try {
      if (!calendars) await refreshCalendars(accountId)
      const all = useCalendar.getState().accounts[accountId]?.calendars ?? []
      const chosen = usePrefs.getState().defaultCalendars[accountId]
      const writable = all.filter((c) => c.writable)
      const target = (
        writable.find((c) => c.href === chosen) ??
        writable.find((c) => !c.sharedBy) ??
        writable[0]
      )?.href
      if (!target) throw new Error('You have no calendar to add it to')
      const r = await importEvents(accountId, target, splitIcs(ics))
      showToast(
        r.added
          ? 'Added to your calendar'
          : r.skipped
            ? 'It’s in your calendar already'
            : 'It couldn’t be added'
      )
      void refreshCalendars(accountId, true)
    } catch (err) {
      showToast(errorText(err), 'error')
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
    const [said, offline] = (useApp.getState().toast?.text ?? 'Answered').split('. You’re offline')
    await trashAnsweredInvitation(
      accountId,
      m,
      `${said.replace(/\.$/, '')}. The invitation went to Trash${offline ? '. You’re offline: both are done when you’re back' : ''}`
    )
  }
  return (
    <>
      {pending && (
        <div className={`mail-banner invite-change${doubt ? ' warning' : ''}`}>
          {doubt ? <ShieldAlert size={15} /> : <CalendarDays size={15} />}
          <span>
            {pending.change === 'cancel'
              ? 'This mail cancels the meeting in your calendar'
              : 'This mail changes the meeting in your calendar'}
            {doubt
              ? `, but Hubbub couldn’t confirm it comes from the organizer (${pending.organizer}): ${doubt}. Nothing was changed.`
              : '. It isn’t applied yet.'}
          </span>
          <button className="btn btn-tertiary small" disabled={busy} onClick={() => void applyChange()}>
            Apply to calendar
          </button>
        </div>
      )}
      <div className="mail-banner invite">
        <CalendarDays size={15} />
        <span>
          {method === 'CANCEL'
            ? 'Cancelled: '
            : method === 'REPLY'
              ? 'Answer to an invitation: '
              : 'Invitation: '}
          <b>{summary || 'an event'}</b>
          {startMs ? ` · ${fullDate(startMs)}` : ''}
        </span>
        {access !== 'off' && (
          <button
            className="btn btn-tertiary small"
            onClick={() => {
              if (startMs) setCalendarDate(accountId, startMs)
              showCalendar(accountId, true)
              setApp((s) => void (s.activeAccountId = accountId))
            }}
          >
            Open the calendar
          </button>
        )}
        {canAnswer ? (
          <div className="event-rsvp mail-rsvp" role="radiogroup" aria-label="Your answer">
            {ANSWERS.map((c) => (
              <button
                key={c.answer}
                role="radio"
                aria-checked={event.myAnswer === c.answer}
                className={event.myAnswer === c.answer ? `on ${c.className}` : undefined}
                disabled={busy}
                onClick={() => void answer(c.answer)}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : (
          mayAnswer(access) &&
          method === 'REQUEST' &&
          !event && (
            <button className="btn btn-tertiary small" disabled={busy} onClick={() => void add()}>
              Add to calendar
            </button>
          )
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
  if (a.notKept)
    showToast(
      `${a.name} isn’t kept on this computer (only attachments up to 2 MB are). It opens when you’re back online.`
    )
  return !!a.notKept
}

function Attachments({ accountId, body }: { accountId: string; body: MailBody }) {
  const list = body.attachments.filter((a) => !a.inline)
  const filesOn = useApp((s) => !!s.accounts[accountId])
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
        showToast(`Added to your keys: ${r.imported.map((i) => i.emails[0] ?? i.name).join(', ')}`)
      else showToast(r.errors[0] ?? 'No key was found in it', 'error')
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  const download = async (a: MailAttachment): Promise<void> => {
    if (notKept(a)) return
    try {
      await window.hubbub.mail.attachment(body.key, a.id, 'downloads')
      showToast(`${a.name} saved in Downloads`)
    } catch (err) {
      showToast(`${a.name} couldn’t be saved: ${errorText(err)}`, 'error')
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
            ? `Save ${items[0].name} in Nextcloud`
            : `Save ${items.length} attachments in Nextcloud`,
        confirmLabel: 'Save here',
        start: '/',
        onPick: async (folder) => {
          try {
            for (const a of items) await window.hubbub.mail.saveToNextcloud(accountId, body.key, a.id, folder)
            showToast(
              items.length === 1
                ? `${items[0].name} saved in your files`
                : `${items.length} attachments saved in your files`
            )
          } catch (err) {
            showToast(`It couldn’t be saved: ${errorText(err)}`, 'error')
            return false
          }
        }
      }
    })
  }
  return (
    <div className="mail-attachments">
      <div className="mail-attachments-head">
        {list.length === 1 ? '1 attachment' : `${list.length} attachments`}
        {list.length > 1 && (
          <>
            <button className="link-btn" onClick={() => void Promise.all(list.map(download))}>
              Save all
            </button>
            {filesOn && (
              <button className="link-btn" onClick={() => toNextcloud(list)}>
                Save all in Nextcloud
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
            title={a.notKept ? 'Not kept on this computer: it opens when you’re back online' : undefined}
          >
            <button className="mail-attachment-open" title={`Open ${a.name}`} onClick={() => void preview(a)}>
              {a.type.startsWith('image/') ? <Image size={18} /> : <FileText size={18} />}
              <span className="mail-attachment-name">{a.name}</span>
              <span className="mail-attachment-size">{formatBytes(a.size)}</span>
            </button>
            {isKeyFile(a) && (
              <button className="icon-btn small" title="Add to your keys" onClick={() => void addKey(a)}>
                <KeyRound size={15} />
              </button>
            )}
            <button className="icon-btn small" title="Save in Downloads" onClick={() => void download(a)}>
              <Download size={15} />
            </button>
            <button className="icon-btn small" title="Save in Nextcloud" onClick={() => toNextcloud([a])}>
              <FolderUp size={15} />
            </button>
            <button
              className="icon-btn small"
              title="Open"
              onClick={() =>
                !notKept(a) &&
                void window.hubbub.mail
                  .openAttachment(body.key, a.id)
                  .catch((err) => showToast(errorText(err), 'error'))
              }
            >
              <ExternalLink size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
