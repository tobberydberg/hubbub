import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  CloudOff,
  Eye,
  FileText,
  LoaderCircle,
  Mail,
  MessageSquare,
  NotebookPen,
  Paperclip,
  Pencil,
  PhoneCall,
  Send,
  Share2,
  KeyRound,
  ListChecks,
  Users,
  Video
} from 'lucide-react'
import type { MailAddress, MailSummary } from '@shared/mail'
import type { CalendarEvent, EventPerson } from '@renderer/lib/caldav'
import type { CallEntry } from '@renderer/lib/call-log'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import { actionItems, isMine, MEETING_CATEGORY } from '@renderer/lib/meeting-notes'
import { isDisplayable, previewText } from '@renderer/lib/messages'
import { fold, type Person } from '@renderer/lib/people'
import { chatKey, setApp, showToast, useApp } from '@renderer/store/app'
import { allCalendars, useCalendar } from '@renderer/store/calendar'
import { useNotes } from '@renderer/store/notes'
import { usePrefs } from '@renderer/store/prefs'
import { resolveTheme } from '@renderer/lib/themes'
import { useStatuses } from '@renderer/store/statuses'
import { STATUS_LABEL } from '@renderer/lib/status'
import { sendMessage, showView } from '@renderer/sync/actions'
import { findEvent, joinEventCall, openEventChat } from '@renderer/sync/calendar'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { loadInitial } from '@renderer/sync/chat'
import { useFeature } from '@renderer/sync/features'
import { openInNextcloud } from '@renderer/sync/files'
import { searchMail, showMail } from '@renderer/sync/mail'
import {
  closeMeetingHub,
  createMeetingNote,
  findMeetingNote,
  findSharedMeetingNote,
  mailAbout,
  meetingCall,
  noteSharing,
  shareMeetingNotes,
  syncNoteSharing,
  type NoteAccess,
  type SharedNote
} from '@renderer/sync/meeting-hub'
import {
  keptNoteText,
  loadNotes,
  openNote,
  refreshOpenNote,
  saveNow,
  typedText,
  typeInNote
} from '@renderer/sync/notes'
import { SharedNoteFile, type SharedNoteView } from '@renderer/sync/shared-note'
import { keepYourVersion, liveKey, useLiveNotes } from '@renderer/sync/text-session'
import { loadDirectory } from '@renderer/sync/people'
import { openMailMessage } from '@renderer/sync/person'
import { useCall } from '@renderer/store/call'
import { Avatar } from '../common/Avatar'
import { TextEditor, useTextEditor } from '../notes/TextEditor'
import { CollabEditor, CollabPeople, collabSaving, hasContent, useTextSession } from '../notes/CollabEditor'
import { Modal, Toggle } from '../common/Modal'
import { FileTypeIcon } from '../channel/Attachments'
import { MessageText } from '../channel/MessageText'
import { openContactCard, openProfileCard } from '../common/ProfileCard'
import { ANSWER_LABEL, dedupe } from './EventPanel'
import { GuestPassword } from '../calls/MeetingPassword'
import { canModerate } from '@renderer/sync/moderation'
import { RoomType } from '@shared/talk-types'
import { dateLocale } from '@renderer/lib/locale'

// The meeting hub: one meeting on a page of its own, with its notes, the mail and chat about it, its
// files and who's coming; after it, how the call went and the notes to share. The event panel opens it.

const time = (ms: number): string =>
  new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })

const minutes = (ms: number): string => {
  const m = Math.round(ms / 60_000)
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`
}

/** Ticks every half minute, for "Starts in …" */
function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function MeetingHub({ accountId, opened }: { accountId: string; opened: CalendarEvent }) {
  // The event as loaded now (changes made meanwhile), or as it was when the hub opened
  useCalendar((s) => s.accounts[accountId]?.view)
  const event = findEvent(accountId, opened.id) ?? opened
  const calendars = useCalendar((s) => s.accounts[accountId])
  const calendar = allCalendars(calendars).find((c) => c.href === event.calendarHref)
  const access = useCalendarAccess(accountId)
  const self = useApp((s) => s.accounts[accountId]?.user)
  const room = useApp((s) => (event.talkToken ? s.accounts[accountId]?.rooms[event.talkToken] : undefined))
  const inCall = useCall(
    (s) => !!event.talkToken && s.active?.accountId === accountId && s.active.token === event.talkToken
  )
  const notesOn = useFeature(accountId, 'notes')
  const mailOn = useFeature(accountId, 'mail')
  const filesOn = useFeature(accountId, 'files')
  const callsOn = useFeature(accountId, 'calls')
  const now = useNow()
  const [noteId, setNoteId] = useState<number | null | undefined>(undefined)
  // Someone else's notes for the meeting, shared with you to open here (and their text, as typed)
  const [shared, setShared] = useState<SharedNote | null>(null)
  const [sharedText, setSharedText] = useState('')
  const [call, setCall] = useState<CallEntry | null>(null)
  const [sharing, setSharing] = useState(false)
  const [people, setPeople] = useState<Person[]>([])

  const ended = now >= event.end
  const live = event.start - 10 * 60_000 <= now && !ended
  const mine = !event.organizer || event.organizer.isMe
  const canEdit = !!calendar?.writable && mine && mayChange(access)
  const invited = dedupe([...(event.organizer ? [event.organizer] : []), ...event.attendees]).filter(
    (p) => !p.resource
  )

  useEffect(() => {
    void loadDirectory(accountId)
      .then((d) => setPeople(d.people))
      .catch(() => undefined)
  }, [accountId])

  // The notes: the organizer's when they share them with you, else yours, found or made when that's
  // what Settings says
  useEffect(() => {
    if (!notesOn) return
    let current = true
    setNoteId(undefined)
    setShared(null)
    void (async () => {
      const theirs =
        opened.organizer && !opened.organizer.isMe
          ? await findSharedMeetingNote(accountId, opened).catch(() => null)
          : null
      if (!current) return
      if (theirs) {
        setShared(theirs)
        setNoteId(null)
        return
      }
      let id = await findMeetingNote(accountId, opened)
      if (!current) return
      if (id === null && usePrefs.getState().meetingNotesAuto) id = await createMeetingNote(accountId, opened)
      if (current) setNoteId(id)
    })()
    return () => {
      current = false
    }
  }, [accountId, opened, notesOn])

  useEffect(() => {
    if (!ended || !callsOn) return
    void meetingCall(accountId, event).then(setCall)
    // Once it's over
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, event.id, ended, callsOn])

  /** The server user behind an invited address */
  const userIdOf = (p: EventPerson): string | undefined => {
    if (p.isMe) return self?.id
    const email = p.email?.toLowerCase()
    const name = fold(p.name)
    return people.find((u) => (email && u.subline?.toLowerCase() === email) || fold(u.name) === name)?.id
  }

  // How long the call went, when there was one of a minute or more; else the meeting as planned
  const held = call?.duration && call.duration >= 60 ? call : null
  const chip = ended
    ? `Ended ${time(held ? (held.startedAt + (held.duration ?? 0)) * 1000 : event.end)} · ${minutes(
        held ? (held.duration ?? 0) * 1000 : event.end - event.start
      )}`
    : now >= event.start
      ? `Started ${minutes(now - event.start)} ago`
      : event.start - now < 24 * 3_600_000
        ? `Starts in ${minutes(event.start - now)}`
        : null

  const joinable = !ended && (!!event.talkToken || !!event.onlineMeeting)

  return (
    <main className="center meeting-hub">
      <div className="hub-scroll">
        <header className="hub-head">
          <div className="hub-head-text">
            <nav className="hub-crumbs">
              <button className="link-btn" onClick={() => closeMeetingHub(accountId)}>
                Calendar
              </button>
              <ChevronRight size={12} /> Meeting hub
            </nav>
            <h1>{event.title}</h1>
            <div className="hub-meta">
              <span>
                {formatDate(event.start, { weekday: 'short' })}, {formatEventTime(event)}
              </span>
              {event.recurrenceId && <span>Repeats</span>}
              {calendar && <span>{calendar.name}</span>}
              {event.organizer && (
                <span>
                  Organizer: {event.organizer.isMe ? 'you' : event.organizer.name || event.organizer.email}
                </span>
              )}
            </div>
          </div>
          <div className="hub-head-actions">
            {chip && <span className={`hub-chip${live ? ' live' : ended ? ' ended' : ''}`}>{chip}</span>}
            {ended && notesOn && noteId != null && (
              <button className="btn btn-tertiary" onClick={() => setSharing(true)}>
                <Share2 size={16} /> Share the notes
              </button>
            )}
            {canEdit && (
              <button
                className="btn btn-tertiary"
                onClick={() => setApp({ modal: { type: 'event-edit', accountId, eventId: event.id } })}
              >
                Edit
              </button>
            )}
            {joinable &&
              (inCall ? (
                <span className="cal-in-call">You’re in the call</span>
              ) : (
                <button
                  className="btn btn-primary"
                  title={event.onlineMeeting && !event.talkToken ? event.onlineMeeting.url : undefined}
                  onClick={() =>
                    event.talkToken
                      ? joinEventCall(accountId, event)
                      : void window.hubbub.app.openExternal(event.onlineMeeting!.url)
                  }
                >
                  <Video size={16} /> Join{' '}
                  {event.onlineMeeting && !event.talkToken ? event.onlineMeeting.service : 'call'}
                </button>
              ))}
          </div>
        </header>

        <div className="hub-grid">
          <div className="hub-col">
            {notesOn && (
              <NotesCard
                accountId={accountId}
                event={event}
                noteId={noteId}
                shared={shared}
                invited={invited}
                onMade={(id) => setNoteId(id)}
                onSharedText={setSharedText}
              />
            )}
            {!ended && mailOn && <MailCard accountId={accountId} title={event.title} />}
          </div>
          <div className="hub-col">
            {ended && callsOn && event.talkToken && (
              <CallCard call={call} invited={invited} selfId={self?.id} userIdOf={userIdOf} />
            )}
            {ended && notesOn && (noteId != null || shared) && (
              <FollowUpCard
                accountId={accountId}
                noteId={noteId ?? null}
                sharedText={shared ? sharedText : undefined}
                me={{ id: self?.id ?? '', name: self?.displayname ?? '' }}
              />
            )}
            {event.talkToken && <ChatCard accountId={accountId} event={event} inRoom={!!room} />}
            {event.talkToken &&
              canModerate(room) &&
              (room?.type === RoomType.Public || room?.type === RoomType.Group) && (
                <Card icon={<KeyRound size={16} />} title="Password for guests" className="hub-password">
                  <GuestPassword accountId={accountId} token={event.talkToken} event={event} editable />
                </Card>
              )}
            {ended && mailOn && <MailCard accountId={accountId} title={event.title} />}
            {filesOn && (
              <FilesCard
                accountId={accountId}
                event={event}
                onAttach={
                  canEdit
                    ? () => setApp({ modal: { type: 'event-edit', accountId, eventId: event.id } })
                    : undefined
                }
              />
            )}
            {invited.length > 0 && <PeopleCard accountId={accountId} invited={invited} userIdOf={userIdOf} />}
          </div>
        </div>
      </div>
      {sharing && noteId != null && (
        <ShareNotesDialog
          accountId={accountId}
          event={event}
          noteId={noteId}
          invited={invited}
          inRoom={!!room}
          mailOn={mailOn}
          onClose={() => setSharing(false)}
        />
      )}
    </main>
  )
}

function Card({
  icon,
  title,
  extra,
  className,
  children
}: {
  icon: React.ReactNode
  title: string
  extra?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`hub-card${className ? ` ${className}` : ''}`}>
      <div className="hub-card-head">
        {icon}
        <span className="hub-card-title">{title}</span>
        {extra}
      </div>
      <div className="hub-card-body">{children}</div>
    </section>
  )
}

function NotesCard({
  accountId,
  event,
  noteId,
  shared,
  invited,
  onMade,
  onSharedText
}: {
  accountId: string
  event: CalendarEvent
  noteId: number | null | undefined
  shared: SharedNote | null
  invited: EventPerson[]
  onMade: (id: number) => void
  onSharedText: (text: string) => void
}) {
  const open = useNotes((s) => s.accounts[accountId]?.open)
  const ownSaving = useNotes((s) => s.accounts[accountId]?.saving ?? 'saved')
  const note = useNotes((s) => s.accounts[accountId]?.notes?.find((n) => n.id === noteId))
  const [ownText, setText] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [making, setMaking] = useState(false)
  const [theirs, setTheirs] = useState<SharedNoteView | null>(null)
  const file = useRef<SharedNoteFile | null>(null)
  // Written together in Hubbub's editor: your note, or the file someone shared with you
  const fileId = shared ? shared.fileId : (noteId ?? null)
  const collab = useTextSession(accountId, fileId && fileId > 0 ? fileId : null, {
    label: () => `Wrote in the notes of “${event.title}”`,
    keepCopy: (markdown) => keepYourVersion(accountId, markdown, MEETING_CATEGORY),
    seed: () => (!shared && noteId != null ? keptNoteText(accountId, noteId) : Promise.resolve(null))
  })
  const view = collab?.view
  const live = useLiveNotes((s) => (fileId ? s[liveKey(accountId, fileId)] : undefined))
  const plain = !collab || view?.status === 'none'
  const inCollab = !!collab && !plain && view?.status !== 'fallback' && view?.status !== 'error'
  // Parts only Text's editor has: the notes in Text's editor, inside the window
  const { url: textUrl, failed: textFailed } = useTextEditor(
    accountId,
    view?.status === 'fallback' ? (shared ? { path: shared.path } : noteId != null ? { noteId } : null) : null
  )
  // In Hubbub's colors, light or dark
  const textTheme = resolveTheme(usePrefs((s) => s.theme)).dark ? 'dark' : 'light'

  // The note opens as Notes' open note: saved by itself as you type, kept when it changes elsewhere
  useEffect(() => {
    if (noteId == null) return
    setText(null)
    void openNote(accountId, noteId)
  }, [accountId, noteId])
  useEffect(() => {
    if (open && open.id === noteId) setText(typedText(accountId, noteId) ?? open.content)
  }, [accountId, noteId, open?.id, open?.etag, open?.content]) // eslint-disable-line react-hooks/exhaustive-deps
  // Someone else's notes without Text on the server: their file, saved by itself as you type and merged
  // with their changes
  useEffect(() => {
    if (!shared || !plain) return
    setTheirs(null)
    const f = new SharedNoteFile(accountId, shared.path, (v) => {
      setTheirs(v)
      onSharedText(v.text ?? '')
    })
    file.current = f
    void f.load()
    return () => {
      file.current = null
      void f.close()
    }
  }, [accountId, shared?.path, plain]) // eslint-disable-line react-hooks/exhaustive-deps
  // What's written together, for following up
  useEffect(() => {
    if (shared && live !== undefined) onSharedText(live)
  }, [shared, live]) // eslint-disable-line react-hooks/exhaustive-deps
  // What others change shows while the hub is open (and in what's read from the notes)
  useEffect(() => {
    if ((noteId == null && !shared) || !plain) return
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (file.current) void file.current.refresh()
      else if (noteId != null) void refreshOpenNote(accountId, noteId)
    }, 15_000)
    return () => clearInterval(t)
  }, [accountId, noteId, shared, plain])
  // The note's title and category, from Notes' list
  useEffect(() => {
    if (noteId != null && !note) void loadNotes(accountId)
  }, [accountId, noteId, note])
  // Leaving the hub saves what's typed
  useEffect(() => () => void saveNow(accountId), [accountId])

  const make = async (): Promise<void> => {
    setMaking(true)
    const id = await createMeetingNote(accountId, event)
    setMaking(false)
    if (id != null) onMade(id)
  }

  const readonly = shared ? !shared.edit : !!open?.readonly
  const text = shared ? (theirs?.text ?? null) : ownText
  const saving = shared ? (theirs?.saving ?? 'saved') : ownSaving
  const save = (): void => void (shared ? file.current?.save() : saveNow(accountId))
  const others = invited.filter((p) => !p.isMe)
  const previewButton = (
    <button
      className={`icon-btn small${preview ? ' active' : ''}`}
      title={preview ? 'Write' : 'Preview'}
      onClick={() => setPreview(!preview)}
    >
      {preview ? <Pencil size={15} /> : <Eye size={15} />}
    </button>
  )
  return (
    <Card
      className="hub-notes"
      icon={<NotebookPen size={16} />}
      title="Meeting notes"
      extra={
        shared ? (
          <>
            <span className="hub-card-sub" title={shared.path}>
              {shared.ownerName}’s notes
            </span>
            {plain && previewButton}
          </>
        ) : (
          noteId != null && (
            <>
              <span className="hub-card-sub">
                Notes › {note?.category || 'Meetings'} › {note?.title ?? '…'}
              </span>
              {plain && previewButton}
              <button
                className="link-btn"
                onClick={() => {
                  void saveNow(accountId).then(() => {
                    showView(accountId, 'notes')
                    void openNote(accountId, noteId)
                  })
                }}
              >
                Open in Notes
              </button>
            </>
          )
        )
      }
    >
      {(noteId != null || shared) && inCollab && collab ? (
        view?.status === 'offline' && !hasContent(collab.session) ? (
          <p className="hub-empty">
            The notes aren’t kept on this computer yet. They open when you’re back online.
          </p>
        ) : view?.status === 'opening' && !hasContent(collab.session) ? (
          <p className="hub-empty">
            <LoaderCircle size={14} className="spin" /> Opening the notes…
          </p>
        ) : (
          <CollabEditor
            className="hub-notes-collab"
            session={collab.session}
            readOnly={readonly || view?.readOnly}
            placeholder="Write the meeting’s notes here. Markdown formats as you type."
          />
        )
      ) : (noteId != null || shared) && view?.status === 'error' ? (
        <p className="hub-empty">{view.reason}</p>
      ) : (noteId != null || shared) && view?.status === 'fallback' ? (
        textUrl ? (
          <TextEditor
            className="hub-notes-live"
            accountId={accountId}
            url={textUrl}
            clipTo=".hub-scroll"
            onError={textFailed}
            theme={textTheme}
          />
        ) : (
          <p className="hub-empty">
            {textUrl === null ? (
              'Nextcloud Text’s editor couldn’t be opened.'
            ) : (
              <>
                <LoaderCircle size={14} className="spin" /> Opening the notes in Nextcloud Text…
              </>
            )}
          </p>
        )
      ) : shared && theirs?.error && theirs.text === null ? (
        <p className="hub-empty">{theirs.error}</p>
      ) : noteId === undefined ? (
        <p className="hub-empty">
          <LoaderCircle size={14} className="spin" /> Looking for the notes…
        </p>
      ) : noteId === null && !shared ? (
        <div className="hub-notes-none">
          <p className="hub-empty">
            No notes for this meeting yet. They’re a note in Notes (in Meetings), made from the template
            “Meeting notes”: Agenda, Notes and Action items.
          </p>
          <button className="btn btn-primary" disabled={making} onClick={() => void make()}>
            <NotebookPen size={16} /> Meeting notes
          </button>
        </div>
      ) : text === null || !plain ? (
        <p className="hub-empty">
          <LoaderCircle size={14} className="spin" /> Opening the notes…
        </p>
      ) : preview ? (
        <div className="hub-notes-preview">
          <MessageText markdown={text} />
        </div>
      ) : (
        <textarea
          className="hub-notes-text"
          value={text}
          readOnly={readonly}
          spellCheck
          aria-label="Meeting notes"
          onChange={(e) => {
            if (file.current) file.current.type(e.target.value)
            else if (noteId != null) {
              setText(e.target.value)
              typeInNote(accountId, noteId, e.target.value)
            }
          }}
          onBlur={save}
        />
      )}
      {(noteId != null || shared) && inCollab && view && view.status !== 'opening' && (
        <div className={`hub-notes-status note-saving ${collabSaving(view)}`}>
          {view.status === 'offline' ? (
            <>
              <CloudOff size={12} /> Offline: kept on this computer, sent when you’re back
            </>
          ) : collabSaving(view) === 'saving' ? (
            <>
              <LoaderCircle size={12} className="spin" /> Saving…
            </>
          ) : (
            <>
              <Users size={12} /> {readonly || view.readOnly ? 'Read only' : 'Saved'} · everyone writing shows
              as they type
              {shared ? ` · shared by ${shared.ownerName}` : ''}
            </>
          )}
          <CollabPeople others={view.others} />
        </div>
      )}
      {(noteId != null || shared) && view?.status === 'fallback' && (
        <div className="hub-notes-status note-saving saved">
          <Users size={12} /> In Nextcloud Text: the notes have {view.reason}
        </div>
      )}
      {(noteId != null || shared) && plain && text !== null && (
        <div className={`hub-notes-status note-saving ${saving}`}>
          {saving === 'saving' ? (
            <>
              <LoaderCircle size={12} className="spin" /> Saving…
            </>
          ) : saving === 'waiting' ? (
            'Not saved yet'
          ) : saving === 'offline' ? (
            <>
              <CloudOff size={12} /> Offline: kept on this computer, saved when you’re back
            </>
          ) : saving === 'failed' ? (
            <>
              <CloudOff size={12} />{' '}
              {shared ? theirs?.error || 'Not saved yet' : 'Not saved: kept on this computer'}
              <button className="link-btn" onClick={save}>
                Try again
              </button>
            </>
          ) : shared ? (
            <>
              <Check size={12} /> {readonly ? 'Read only' : 'Saved'} · shared by {shared.ownerName}
              {readonly ? '' : ', everyone invited can edit'} · writing together live needs Nextcloud Text
            </>
          ) : (
            <>
              <Check size={12} /> Saved{readonly ? ' · read only' : ''}
              {others.length
                ? ' · writing together live needs Nextcloud Text'
                : ' · only you see these notes until you share them'}
            </>
          )}
        </div>
      )}
      {noteId != null && others.length > 0 && (
        <NotesAccess accountId={accountId} noteId={noteId} others={others} />
      )}
    </Card>
  )
}

/** A list of names: "Bob", "Bob and Carol", "Bob, Carol and Dan" */
const names = (list: string[]): string =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`

/** Everyone invited can edit: the note shared with each invited server user, and who has it */
function NotesAccess({
  accountId,
  noteId,
  others
}: {
  accountId: string
  noteId: number
  others: EventPerson[]
}) {
  const [access, setAccess] = useState<NoteAccess | null>(null)
  const [busy, setBusy] = useState(false)
  // Kept in step with who's invited: when the hub opens and when the invitation changes
  const key = others
    .map((p) => (p.email ?? p.name).toLowerCase())
    .sort()
    .join(',')
  useEffect(() => {
    let current = true
    void syncNoteSharing(accountId, noteId, others)
      .then((a) => current && setAccess(a))
      .catch(() => undefined)
    return () => {
      current = false
    }
    // When who's invited changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, noteId, key])

  const on = access?.on ?? noteSharing(accountId, noteId).on
  const toggle = async (value: boolean): Promise<void> => {
    setBusy(true)
    try {
      setAccess(await syncNoteSharing(accountId, noteId, others, value))
    } catch (err) {
      showToast(
        `The notes’ sharing couldn’t be changed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }
  const editors = access?.users.filter((u) => u.edit).map((u) => u.name) ?? []
  const readers = access?.users.filter((u) => !u.edit).map((u) => u.name) ?? []
  const mailOnly = access?.mailOnly.map((p) => p.name || p.email || '') ?? []
  return (
    <div className="hub-notes-access">
      <div className="hub-notes-access-head">
        <Users size={14} />
        <span className="hub-notes-access-title">Everyone invited can edit</span>
        <Toggle on={on} disabled={busy} onChange={(v) => void toggle(v)} />
      </div>
      <p className="hub-muted">
        {!access ? (
          'Checking who can open the notes…'
        ) : (
          <>
            {editors.length
              ? `${names(editors)} can edit them, in Hubbub or Nextcloud. `
              : on
                ? 'Nobody invited is on this server. '
                : 'Only you see these notes until you share them. '}
            {readers.length > 0 && `${names(readers)} can read them. `}
            {on && access.without.length > 0 && `Not shared with ${names(access.without)} yet. `}
            {mailOnly.length > 0 &&
              `${names(mailOnly)} ${mailOnly.length === 1 ? 'is' : 'are'} invited by mail only: share the notes with a view-only link.`}
          </>
        )}
      </p>
    </div>
  )
}

function MailCard({ accountId, title }: { accountId: string; title: string }) {
  const [mail, setMail] = useState<MailSummary[] | null | undefined>(undefined)
  useEffect(() => {
    let current = true
    void mailAbout(accountId, title)
      .catch(() => null)
      .then((m) => current && setMail(m))
    return () => {
      current = false
    }
  }, [accountId, title])
  if (mail === null) return null
  const openThread = async (): Promise<void> => {
    showMail(accountId)
    await searchMail(accountId, `subject:"${title.replace(/"/g, '')}"`)
  }
  return (
    <Card
      icon={<Mail size={16} />}
      title="Mail about this meeting"
      extra={
        !!mail?.length && (
          <button className="link-btn" onClick={() => void openThread()}>
            Open the thread
          </button>
        )
      }
    >
      {mail === undefined ? (
        <p className="hub-empty">
          <LoaderCircle size={14} className="spin" /> Looking in your mail…
        </p>
      ) : !mail.length ? (
        <p className="hub-empty">No mail with “{title}” in its subject.</p>
      ) : (
        mail.map((m) => (
          <button
            key={`${m.account}/${m.folder}/${m.id}`}
            className="hub-row"
            onClick={() => void openMailMessage(accountId, m, m.from[0]?.email ?? '')}
          >
            <span className="hub-row-who">{m.from[0]?.name || m.from[0]?.email || '?'}</span>
            <span className="hub-row-text">{m.subject}</span>
            <span className="hub-row-when">{shortWhen(m.date)}</span>
          </button>
        ))
      )}
    </Card>
  )
}

function shortWhen(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return time(ms)
  const yesterday = new Date(today.getTime() - 86_400_000)
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
}

const NO_IDS: number[] = []

function ChatCard({
  accountId,
  event,
  inRoom
}: {
  accountId: string
  event: CalendarEvent
  inRoom: boolean
}) {
  const token = event.talkToken!
  const key = chatKey(accountId, token)
  const loaded = useApp((s) => !!s.chats[key]?.loaded)
  const ids = useApp((s) => s.chats[key]?.ids ?? NO_IDS)
  const byId = useApp((s) => s.chats[key]?.byId)
  const unread = useApp((s) => s.accounts[accountId]?.rooms[token]?.unreadMessages ?? 0)
  const roomName = useApp((s) => s.accounts[accountId]?.rooms[token]?.displayName)
  const [text, setText] = useState('')
  useEffect(() => {
    if (inRoom && !loaded) void loadInitial(accountId, token, 30)
  }, [accountId, token, inRoom, loaded])
  const latest = useMemo(
    () =>
      ids
        .map((id) => byId?.[id])
        .filter((m): m is NonNullable<typeof m> => !!m && isDisplayable(m) && !m.systemMessage)
        .slice(-4),
    [ids, byId]
  )
  const send = (): void => {
    if (!text.trim()) return
    void sendMessage(accountId, token, text)
    setText('')
  }
  return (
    <Card
      icon={<MessageSquare size={16} />}
      title="Chat"
      extra={
        <>
          {unread > 0 && <span className="hub-badge">{unread} new</span>}
          <button className="link-btn" onClick={() => openEventChat(accountId, event)}>
            Open
          </button>
        </>
      }
    >
      {!inRoom ? (
        <p className="hub-empty">You’re not in this conversation. Open joins it.</p>
      ) : !loaded ? (
        <p className="hub-empty">
          <LoaderCircle size={14} className="spin" /> Loading the chat…
        </p>
      ) : (
        <>
          {!latest.length && <p className="hub-empty">Nothing written yet.</p>}
          {latest.map((m) => (
            <div key={m.id} className="hub-chat-msg">
              <Avatar
                accountId={accountId}
                userId={m.actorType === 'users' ? m.actorId : undefined}
                name={m.actorDisplayName || '?'}
                size={24}
              />
              <div className="hub-chat-text">
                <div>
                  <b>{m.actorDisplayName}</b> <span className="hub-row-when">{time(m.timestamp * 1000)}</span>
                </div>
                <div className="hub-chat-body">{previewText(m)}</div>
              </div>
            </div>
          ))}
          <div className="hub-chat-write">
            <input
              className="input"
              placeholder={`Write to ${roomName || event.title}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <button className="icon-btn" title="Send" disabled={!text.trim()} onClick={send}>
              <Send size={16} />
            </button>
          </div>
        </>
      )}
    </Card>
  )
}

function FilesCard({
  accountId,
  event,
  onAttach
}: {
  accountId: string
  event: CalendarEvent
  onAttach?: () => void
}) {
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl)
  const files = event.attachments ?? []
  if (!files.length && !onAttach) return null
  return (
    <Card
      icon={<Paperclip size={16} />}
      title="Files"
      extra={
        onAttach && (
          <button className="link-btn" onClick={onAttach}>
            Attach
          </button>
        )
      }
    >
      {!files.length && <p className="hub-empty">No files on this meeting.</p>}
      {files.map((a) => {
        const name = a.name.split('/').pop() || a.name
        return (
          <button
            key={a.fileId ?? a.url}
            className="hub-row"
            title={`Open ${name}`}
            onClick={() =>
              server && a.url.startsWith(server)
                ? openInNextcloud(accountId, a.url)
                : void window.hubbub.app.openExternal(a.url)
            }
          >
            <span className="file-icon">
              <FileTypeIcon mime={a.mime} />
            </span>
            <span className="hub-row-text">{name}</span>
            <span className="hub-row-when">
              {server && a.url.startsWith(server) ? 'in Nextcloud' : 'by link'}
            </span>
          </button>
        )
      })}
    </Card>
  )
}

function PeopleCard({
  accountId,
  invited,
  userIdOf
}: {
  accountId: string
  invited: EventPerson[]
  userIdOf: (p: EventPerson) => string | undefined
}) {
  const statuses = useStatuses((s) => s.accounts[accountId])
  const yes = invited.filter((p) => p.answer === 'ACCEPTED' || (!p.answer && p === invited[0])).length
  return (
    <Card
      icon={<Users size={16} />}
      title="People"
      extra={
        <span className="hub-card-sub">
          {invited.length} invited · {yes} yes
        </span>
      }
    >
      {invited.map((p, i) => {
        const id = userIdOf(p)
        const status = id && !p.isMe ? statuses?.[id] : undefined
        const answer = !p.answer && i === 0 ? null : ANSWER_LABEL[p.answer ?? 'NEEDS-ACTION']
        return (
          <div key={p.email ?? p.name} className="hub-person">
            <Avatar
              accountId={accountId}
              userId={id}
              name={p.name || p.email || '?'}
              size={28}
              status={status?.status ?? null}
            />
            <span
              className="hub-person-name profile-link"
              title={p.email}
              onClick={(e) => {
                if (id) openProfileCard(accountId, id, p.name || id, e.currentTarget)
                else if (p.email) openContactCard(accountId, p.email, p.name, e.currentTarget)
              }}
            >
              {p.name || p.email}
              {p.isMe && ' (you)'}
              <span className="hub-person-sub">
                {p.isMe
                  ? ''
                  : id
                    ? status?.message
                      ? ` · ${status.icon ?? ''} ${status.message}`
                      : status && status.status !== 'online'
                        ? ` · ${STATUS_LABEL[status.status] ?? status.status}`
                        : ''
                    : p.email
                      ? ' · guest, by mail'
                      : ''}
              </span>
            </span>
            <span className={`event-person-answer ${answer ? answer.className : 'ans-yes'}`}>
              {answer ? answer.label : 'Organizer'}
            </span>
          </div>
        )
      })}
    </Card>
  )
}

function CallCard({
  call,
  invited,
  selfId,
  userIdOf
}: {
  call: CallEntry | null
  invited: EventPerson[]
  selfId?: string
  userIdOf: (p: EventPerson) => string | undefined
}) {
  if (!call)
    return (
      <Card icon={<PhoneCall size={16} />} title="The call">
        <p className="hub-empty">No call in the meeting’s conversation around its time.</p>
      </Card>
    )
  const start = call.startedAt * 1000
  const end = start + (call.duration ?? 0) * 1000
  const iWasThere = call.direction !== 'missed'
  const joinedIds = new Set([...call.people.map((p) => p.id), ...(iWasThere && selfId ? [selfId] : [])])
  const joinedNames = new Set(call.people.map((p) => fold(p.name)))
  const missing = invited.filter((p) => {
    const id = userIdOf(p)
    return id ? !joinedIds.has(id) : !joinedNames.has(fold(p.name))
  })
  const names = [...(iWasThere ? ['you'] : []), ...call.people.map((p) => p.name)]
  return (
    <Card
      icon={<PhoneCall size={16} />}
      title="The call"
      extra={
        <span className="hub-card-sub">
          {time(start)}–{time(end)}
        </span>
      }
    >
      <p className="hub-text">
        {names.length} {invited.length ? `of ${invited.length} ` : ''}joined: {names.join(', ')}
      </p>
      {missing.length > 0 && (
        <p className="hub-text hub-muted">
          {missing.map((p) => (p.name || p.email || '').split(' ')[0]).join(', ')}{' '}
          {missing.length === 1 ? 'didn’t' : 'didn’t'} join. Shared notes reach them too.
        </p>
      )}
    </Card>
  )
}

function FollowUpCard({
  accountId,
  noteId,
  sharedText,
  me
}: {
  accountId: string
  noteId: number | null
  /** Someone else's notes, as typed */
  sharedText?: string
  me: { id: string; name: string }
}) {
  const open = useNotes((s) => s.accounts[accountId]?.open)
  const live = useLiveNotes((s) => (noteId != null ? s[liveKey(accountId, noteId)] : undefined))
  const content =
    sharedText ??
    live ??
    (noteId != null && open?.id === noteId ? (typedText(accountId, noteId) ?? open.content) : '')
  const items = actionItems(content).filter((i) => !i.done)
  const mine = items.filter((i) => isMine(i, me))
  return (
    <Card icon={<ListChecks size={16} />} title="Follow up">
      {!items.length ? (
        <p className="hub-empty">No open action items in the notes.</p>
      ) : (
        <>
          {mine.map((i) => (
            <div key={i.text} className="hub-row static">
              <FileText size={14} />
              <span className="hub-row-text">{i.text}</span>
              {i.due && <span className="hub-row-when">{i.due}</span>}
            </div>
          ))}
          <p className="hub-text hub-muted">
            {mine.length
              ? `${mine.length === 1 ? 'This one is' : 'These are'} yours. `
              : 'None of them is yours. '}
            {items.length - mine.length > 0 &&
              `${items.length - mine.length} more for others, who see them when you share the notes.`}
          </p>
        </>
      )}
    </Card>
  )
}

function ShareNotesDialog({
  accountId,
  event,
  noteId,
  invited,
  inRoom,
  mailOn,
  onClose
}: {
  accountId: string
  event: CalendarEvent
  noteId: number
  invited: EventPerson[]
  inRoom: boolean
  mailOn: boolean
  onClose: () => void
}) {
  const roomName = useApp((s) =>
    event.talkToken ? s.accounts[accountId]?.rooms[event.talkToken]?.displayName : ''
  )
  const recipients: MailAddress[] = invited
    .filter((p) => !p.isMe && p.email)
    .map((p) => ({ email: p.email!, ...(p.name ? { name: p.name } : {}) }))
  const canChat = !!event.talkToken && inRoom
  const canMail = mailOn && recipients.length > 0
  const day = new Date(event.start).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })
  const [chat, setChat] = useState(canChat)
  const [mail, setMail] = useState(canMail)
  const [link, setLink] = useState(false)
  const [encrypt, setEncrypt] = useState(false)
  const [subject, setSubject] = useState(`Notes: ${event.title}, ${day}`)
  const [busy, setBusy] = useState(false)
  const [withoutKeys, setWithoutKeys] = useState<string[] | null>(null)
  const done = useRef(false)

  useEffect(() => {
    void window.hubbub.mailKeys
      .list()
      .then((keys) => {
        const have = new Set(
          keys.filter((k) => !k.hasPrivate).flatMap((k) => k.emails.map((e) => e.toLowerCase()))
        )
        setWithoutKeys(
          recipients.filter((r) => !have.has(r.email.toLowerCase())).map((r) => r.name || r.email)
        )
      })
      .catch(() => setWithoutKeys(null))
    // Once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const share = async (): Promise<void> => {
    if (done.current) return
    setBusy(true)
    const ok = await shareMeetingNotes(accountId, event, noteId, {
      chat: chat && canChat,
      mail: mail && canMail,
      link,
      encrypt: encrypt && mail,
      to: recipients,
      subject
    })
    setBusy(false)
    if (ok) {
      done.current = true
      onClose()
    }
  }

  const label = chat && mail ? 'Post and write the mail' : chat ? 'Post' : 'Write the mail'
  return (
    <Modal
      title="Share the notes"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || (!chat && !mail)}
            onClick={() => void share()}
          >
            <Share2 size={16} /> {label}
          </button>
        </>
      }
    >
      <div className="hub-share">
        {event.talkToken && (
          <label className={`hub-share-option${canChat ? '' : ' disabled'}`}>
            <input
              type="checkbox"
              checked={chat && canChat}
              disabled={!canChat}
              onChange={(e) => setChat(e.target.checked)}
            />
            <span>
              <b>Post them in the meeting chat</b>
              <span className="hub-muted">
                {canChat
                  ? `${roomName || event.title}. Action items say who they’re for.`
                  : 'You’re not in the meeting’s conversation.'}
              </span>
            </span>
          </label>
        )}
        {mailOn && (
          <label className={`hub-share-option${canMail ? '' : ' disabled'}`}>
            <input
              type="checkbox"
              checked={mail && canMail}
              disabled={!canMail}
              onChange={(e) => setMail(e.target.checked)}
            />
            <span>
              <b>Mail them to everyone invited</b>
              <span className="hub-muted">
                {canMail
                  ? `${recipients.length} ${recipients.length === 1 ? 'person' : 'people'}, also those outside the server. The mail opens to read over and send.`
                  : 'Nobody invited has an email address.'}
              </span>
            </span>
          </label>
        )}
        {mail && canMail && (
          <div className="hub-share-mail">
            <div className="hub-share-to">
              <span className="hub-muted">To</span>
              {recipients.map((r) => (
                <span key={r.email} className="mail-chip" title={r.email}>
                  {r.name || r.email}
                </span>
              ))}
            </div>
            <label className="hub-share-subject">
              <span className="hub-muted">Subject</span>
              <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>
          </div>
        )}
        <label className="hub-share-option">
          <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} />
          <span>
            <b>Add a view-only link to the note</b>
            <span className="hub-muted">
              A public link: anyone with it can read the note as it is then and later.
            </span>
          </span>
        </label>
        {mail && canMail && (
          <label className="hub-share-option">
            <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
            <span>
              <b>Encrypt the mail</b>
              <span className="hub-muted">
                {withoutKeys === null
                  ? 'With the keys you have for the people invited.'
                  : withoutKeys.length
                    ? `No key yet for ${withoutKeys.join(', ')}: you’re asked before it goes to them unencrypted.`
                    : 'You have a key for everyone.'}
              </span>
            </span>
          </label>
        )}
      </div>
    </Modal>
  )
}
