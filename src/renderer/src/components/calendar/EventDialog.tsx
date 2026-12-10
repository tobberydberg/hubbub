import { isMsHref } from '@renderer/lib/graph-map'
import { useMsShown } from '@renderer/sync/microsoft'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { t as tr } from '@renderer/i18n'
import { Video, X } from 'lucide-react'
import { addDays, reminderText } from '@renderer/lib/calendar-time'
import {
  optionsOf,
  parseStored,
  keepUnread,
  repeatOf,
  type EventDraft,
  type Invitee,
  type Repeat
} from '@renderer/lib/ical-edit'
import { hasFeature, setApp, showToast, useApp, type ModalState } from '@renderer/store/app'
import { nextcloud, ShareType } from '@renderer/api/nextcloud'
import { attachmentsOf, type EventAttachment } from '@renderer/lib/caldav'
import { useDropTarget } from '../common/drop'
import { emailsOf } from '@renderer/sync/person'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { findEvent } from '@renderer/sync/calendar'
import { inviteeFor, organizerFor, saveEvent } from '@renderer/sync/calendar-edit'
import { generatePassword, passwordsForced } from '@renderer/sync/meeting-password'
import { passwordProblem } from '@renderer/lib/meeting-password'
import { usePeopleSearch } from '@renderer/sync/people'
import { useContactSearch } from '@renderer/sync/contacts'
import { useMsSuggestions } from '@renderer/sync/ms-directory'
import { Avatar } from '../common/Avatar'
import { Modal, Toggle } from '../common/Modal'
import { RepeatEditor } from './RepeatEditor'
import { FindATime } from './FindATime'
import { RoomPicker } from './RoomPicker'
import { baseName, EventAttachments } from './EventAttachments'
import { PasswordField } from '../calls/MeetingPassword'

// Creating and editing calendar events. Editing starts from the event as the server has it, so
// what the dialog doesn't show (a custom repeat rule, other apps' details) is kept.

const close = (): void => setApp({ modal: null })

/** Minutes before the start */
const REMINDERS: (number | null)[] = [null, 0, 5, 10, 15, 30, 60, 1440]

const pad = (n: number): string => String(n).padStart(2, '0')
const dateInput = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const timeInput = (ms: number): string => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromInputs = (date: string, time = '00:00'): number => new Date(`${date}T${time}`).getTime()
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface Guest extends Invitee {
  userId?: string
}

/** The next half hour, an hour long */
function defaultTimes(): { start: number; end: number } {
  const now = new Date()
  now.setMinutes(now.getMinutes() < 30 ? 30 : 60, 0, 0)
  return { start: now.getTime(), end: now.getTime() + 3_600_000 }
}

export function EventDialog({ modal }: { modal: Extract<ModalState, { type: 'event-edit' }> }) {
  const { t } = useTranslation(['calendar', 'common'])
  const { accountId } = modal
  const existing = modal.eventId ? findEvent(accountId, modal.eventId) : undefined
  // A Microsoft event isn't stored as iCalendar: there's nothing to read, and Graph keeps what isn't sent
  const ms365 = !!existing && isMsHref(existing.href)
  const template = existing ? undefined : modal.template
  const ncCalendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const msCalendars = useCalendar((s) => s.accounts[accountId]?.microsoft)
  const ms = useMsShown(accountId, 'calendar')
  const msKey = `${ms.onlyMs}|${ms.accounts.join(',')}`
  // Nextcloud's and the Microsoft accounts' shown here; in an account's hub only its own
  const calendars = useMemo(
    () => [
      ...(ms.onlyMs ? [] : (ncCalendars ?? [])),
      ...(msCalendars ?? []).filter((c) => ms.accounts.includes(c.source?.id ?? ''))
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ncCalendars, msCalendars, msKey]
  )
  const talkSupported = useApp((s) => hasFeature(s.accounts[accountId], 'conversation-v4'))
  const writable = useMemo(
    () => calendars.filter((c) => c.writable && !(existing && !isMsHref(existing.href) && isMsHref(c.href))),
    [calendars, existing]
  )
  // An event moves only between the user's own calendars (of Nextcloud, or of one Microsoft account)
  const choices = useMemo(() => {
    if (!existing) return writable
    if (isMsHref(existing.href) || isMsHref(existing.calendarHref))
      return writable.filter((c) => c.href === existing.calendarHref)
    const own = writable.filter((c) => !c.sharedBy)
    return own.some((c) => c.href === existing.calendarHref)
      ? own
      : writable.filter((c) => c.href === existing.calendarHref)
  }, [writable, existing])

  const initial = existing
    ? { start: existing.start, end: existing.allDay ? addDays(existing.end, -1) : existing.end }
    : modal.start !== undefined
      ? { start: modal.start, end: modal.end ?? modal.start + 3_600_000 }
      : defaultTimes()
  const [title, setTitle] = useState(existing?.title ?? template?.title ?? '')
  const [allDay, setAllDay] = useState(existing?.allDay ?? modal.allDay ?? false)
  const [startDate, setStartDate] = useState(dateInput(initial.start))
  const [startTime, setStartTime] = useState(timeInput(initial.start))
  const [endDate, setEndDate] = useState(dateInput(initial.end))
  const [endTime, setEndTime] = useState(timeInput(initial.end))
  // A Microsoft event's repeating is kept as it is (Hubbub doesn't read Graph's rules back). Any other
  // event's is kept too until the stored event is read: the occurrence on screen doesn't carry the rule,
  // and "none" would take the series apart
  const [repeat, setRepeat] = useState<Repeat>(existing ? 'keep' : null)
  const [calendarHref, setCalendarHref] = useState(existing?.calendarHref ?? template?.calendarHref ?? '')
  const [location, setLocation] = useState(
    existing?.talkToken ? '' : (existing?.location ?? template?.location ?? '')
  )
  const [description, setDescription] = useState(existing?.description ?? template?.description ?? '')
  const [reminder, setReminder] = useState<number | null>(
    existing ? (existing.reminders[0] ?? null) : template ? template.reminder : 10
  )
  const [guests, setGuests] = useState<Guest[]>(
    existing?.attendees.filter((a) => !a.isMe && a.email).map((a) => ({ name: a.name, email: a.email! })) ??
      template?.attendees ??
      []
  )
  const [withTalk, setWithTalk] = useState(false)
  // The password guests need to join the Talk conversation by its link; required where the server says
  const [talkPassword, setTalkPassword] = useState('')
  const [passwordInInvite, setPasswordInInvite] = useState(false)
  const forced = useApp((s) => passwordsForced(s.accounts[accountId]))
  const [loading, setLoading] = useState(!!existing && !ms365)
  // The stored event couldn't be read (offline, or the server didn't answer): what only it knows (its
  // repeating, attachments and invitation options) can't be changed here, and is saved as it is
  const [unread, setUnread] = useState(false)
  // Outlook's meeting options; allowed unless the stored meeting says otherwise
  const [forwarding, setForwarding] = useState(true)
  const [proposals, setProposals] = useState(true)
  const [saving, setSaving] = useState(false)
  // Files attached; null while the stored event is read
  const [attachments, setAttachments] = useState<EventAttachment[] | null>(existing && !ms365 ? null : [])
  const [shareFiles, setShareFiles] = useState(true)
  // A person dragged here from the chat, a mail or Contacts: invited
  const personDrop = useDropTarget(['person'], (item) => {
    if (item.kind !== 'person') return
    void (async () => {
      const email =
        item.email ?? (await emailsOf(accountId, { userId: item.userId, name: item.name }).catch(() => []))[0]
      if (!email) return setError(t('dialog.noMailAddress', { name: item.name }))
      setGuests((g) =>
        g.some((x) => x.email.toLowerCase() === email.toLowerCase()) ? g : [...g, { name: item.name, email }]
      )
    })()
  })
  const [error, setError] = useState<string | null>(null)

  // New events go into the default calendar from the settings, else the first one the user owns
  const defaultHref = usePrefs((s) => s.defaultCalendars[accountId])
  useEffect(() => {
    if (calendarHref || !writable.length) return
    const preferred = writable.find((c) => c.href === defaultHref)
    setCalendarHref((preferred ?? writable.find((c) => !c.sharedBy) ?? writable[0]).href)
  }, [calendarHref, writable, defaultHref])

  // Editing: the repeat rule as stored, which the occurrence on screen doesn't carry
  useEffect(() => {
    if (!existing || ms365) return
    let alive = true
    window.hubbub
      .calendarObject(accountId, { method: 'GET', href: existing.href })
      .then((res) => {
        if (!alive) return
        if (res.status === 200) {
          const { master } = parseStored(res.body)
          setRepeat(repeatOf(master))
          setAttachments(attachmentsOf(master))
          const options = optionsOf(master)
          setForwarding(options.forwarding)
          setProposals(options.proposals)
        } else setUnread(true)
        setLoading(false)
      })
      .catch(() => {
        if (!alive) return
        setUnread(true)
        setLoading(false)
      })
    return () => {
      alive = false
    }
    // Once, for the event the dialog opened with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const start = allDay ? fromInputs(startDate) : fromInputs(startDate, startTime)
  const end = allDay ? addDays(fromInputs(endDate), 1) : fromInputs(endDate, endTime)
  const timesValid = !Number.isNaN(start) && !Number.isNaN(end) && end > start
  const organizer = organizerFor(accountId)
  const needsEmail = guests.length > 0 && !organizer
  const makingTalk = talkSupported && withTalk && !existing?.talkToken
  const passwordIssue = makingTalk && talkPassword ? passwordProblem(talkPassword) : null
  const needsPassword = makingTalk && forced && !talkPassword

  const save = async (): Promise<void> => {
    // Not before the stored event is read (Enter in the title gets here too)
    if (!timesValid || saving || loading || !calendarHref) return
    setSaving(true)
    // Invitees can open the files only when they're shared with them: by link, as Nextcloud Calendar does
    const files =
      attachments && guests.length && shareFiles
        ? await shareWithInvitees(accountId, attachments)
        : attachments
    const whole: EventDraft = {
      title: title.trim(),
      start,
      end,
      allDay,
      location: existing?.talkToken && !location ? (existing.location ?? '') : location,
      description,
      reminder,
      repeat,
      attendees: guests.map(({ name, email, room }) => ({ name, email, ...(room ? { room } : {}) })),
      forwarding,
      proposals,
      attachments: files ?? undefined
    }
    const draft = unread ? keepUnread(whole) : whole
    const ok = await saveEvent(accountId, {
      calendarHref,
      draft,
      existing,
      withTalk: withTalk && !existing?.talkToken,
      talkParticipants: guests.flatMap((g) => (g.userId ? [g.userId] : [])),
      talkPassword: makingTalk && talkPassword ? talkPassword : undefined,
      passwordInInvite
    })
    setSaving(false)
    if (ok) close()
  }

  // Keep the end after the start when the start moves
  const moveStart = (date: string, time: string): void => {
    const before = allDay ? fromInputs(startDate) : fromInputs(startDate, startTime)
    const after = allDay ? fromInputs(date) : fromInputs(date, time)
    setStartDate(date)
    setStartTime(time)
    if (!Number.isNaN(before) && !Number.isNaN(after) && !Number.isNaN(end)) {
      const shifted = (allDay ? fromInputs(endDate) : end) + (after - before)
      setEndDate(dateInput(shifted))
      if (!allDay) setEndTime(timeInput(shifted))
    }
  }

  return (
    <Modal
      title={existing ? t('dialog.edit') : template?.copy ? t('dialog.copy') : t('sidebar.newEvent')}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={
              !timesValid ||
              saving ||
              loading ||
              !calendarHref ||
              needsEmail ||
              needsPassword ||
              !!passwordIssue
            }
            onClick={() => void save()}
          >
            {guests.length && !existing ? t('dialog.sendInvitations') : t('common:actions.save')}
          </button>
        </>
      }
    >
      <div className="event-form">
        <input
          className="input event-form-title"
          autoFocus
          placeholder={t('dialog.title')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />

        <div className="event-form-times">
          <label className="field-label" htmlFor="event-start-date">
            {t('dialog.start')}
          </label>
          <div className="event-form-pair">
            <input
              id="event-start-date"
              className="input"
              type="date"
              aria-label={t('dialog.startDate')}
              value={startDate}
              onChange={(e) => moveStart(e.target.value, startTime)}
            />
            {!allDay && (
              <input
                className="input"
                type="time"
                aria-label={t('dialog.startTime')}
                value={startTime}
                onChange={(e) => moveStart(startDate, e.target.value)}
              />
            )}
          </div>
          <label className="field-label" htmlFor="event-end-date">
            {t('dialog.end')}
          </label>
          <div className="event-form-pair">
            <input
              id="event-end-date"
              className="input"
              type="date"
              aria-label={t('dialog.endDate')}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            {!allDay && (
              <input
                className="input"
                type="time"
                aria-label={t('dialog.endTime')}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            )}
          </div>
        </div>
        <div className="event-form-row">
          <label className="event-form-toggle">
            <Toggle
              on={allDay}
              onChange={(v) => {
                setAllDay(v)
                if (!v && startDate === endDate && startTime === endTime)
                  setEndTime(timeInput(start + 3_600_000))
              }}
            />
            {t('eventTime.allDay')}
          </label>
        </div>
        <label className="field-label">{t('repeat.label')}</label>
        <RepeatEditor
          key={loading ? 'loading' : 'loaded'}
          value={repeat}
          start={start}
          disabled={loading || unread}
          onChange={setRepeat}
        />
        {unread && <p className="help">{t('dialog.unread')}</p>}
        {!timesValid && <p className="error-text">{t('dialog.endBeforeStart')}</p>}
        {existing?.recurrenceId && <p className="help">{t('dialog.wholeSeries')}</p>}

        <label className="field-label">{t('io.calendar')}</label>
        <select
          className="input"
          value={calendarHref}
          disabled={choices.length < 2}
          onChange={(e) => setCalendarHref(e.target.value)}
        >
          {choices.map((c) => (
            <option key={c.href} value={c.href}>
              {c.name}
              {c.sharedBy ? ` (${c.sharedBy})` : ''}
            </option>
          ))}
        </select>

        {talkSupported && !existing?.talkToken && (
          <label className="event-form-toggle talk">
            <Toggle
              on={withTalk}
              onChange={(on) => {
                setWithTalk(on)
                // Where the server wants one, one is made up to start with
                if (on && forced && !talkPassword)
                  void generatePassword(accountId).then((pw) => setTalkPassword((p) => p || pw))
              }}
            />
            <Video size={16} /> {t('dialog.addTalk')}
            <span className="help">{t('dialog.addTalkHelp')}</span>
          </label>
        )}
        {makingTalk && (
          <div className="event-form-password">
            <label className="field-label">{t('dialog.guestPassword')}</label>
            <PasswordField
              accountId={accountId}
              value={talkPassword}
              onChange={setTalkPassword}
              required={forced}
            />
            <p className="help">
              {forced
                ? t('dialog.passwordForced')
                : talkPassword
                  ? t('dialog.passwordSet')
                  : t('dialog.passwordEmpty')}
            </p>
            {passwordIssue && <p className="error-text">{passwordIssue}</p>}
            {talkPassword && (
              <label className="perm-row pw-in-invite">
                <input
                  type="checkbox"
                  checked={passwordInInvite}
                  onChange={(e) => setPasswordInInvite(e.target.checked)}
                />
                {t('dialog.passwordInInvite')}
              </label>
            )}
            {talkPassword && (
              <p className="help">
                {passwordInInvite ? t('dialog.passwordInInviteOn') : t('dialog.passwordInInviteOff')}
              </p>
            )}
          </div>
        )}
        {existing?.talkToken && (
          <p className="help event-form-has-talk">
            <Video size={14} /> {t('dialog.hasTalk')}
          </p>
        )}

        <label className="field-label">{t('dialog.place')}</label>
        <input
          className="input"
          placeholder={t('dialog.placePlaceholder')}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        {timesValid && !allDay && (
          <RoomPicker
            accountId={accountId}
            organizer={organizer?.email}
            start={start}
            end={end}
            booked={guests.map((g) => g.email.toLowerCase())}
            onBook={(room) => {
              setGuests([...guests, { name: room.name, email: room.email, room: true }])
              if (!location.trim()) setLocation(room.name)
            }}
          />
        )}

        <label className="field-label">{t('dialog.invite')}</label>
        <div className={`ev-guest-drop${personDrop.over ? ' drop-target' : ''}`} {...personDrop.props}>
          <GuestPicker accountId={accountId} guests={guests} onChange={setGuests} onError={setError} />
        </div>
        {needsEmail && <p className="error-text">{t('dialog.noEmail')}</p>}
        {error && <p className="error-text">{error}</p>}
        {guests.length > 0 && organizer && timesValid && (
          <FindATime
            accountId={accountId}
            me={organizer}
            people={guests}
            start={start}
            end={end}
            allDay={allDay}
            onPick={(at) => moveStart(dateInput(at), timeInput(at))}
          />
        )}
        {guests.length > 0 && !unread && (
          <div className="invite-options">
            <label className="perm-row">
              <input type="checkbox" checked={forwarding} onChange={(e) => setForwarding(e.target.checked)} />
              {t('dialog.forwarding')}
            </label>
            <label className="perm-row">
              <input type="checkbox" checked={proposals} onChange={(e) => setProposals(e.target.checked)} />
              {t('dialog.proposals')}
            </label>
            <p className="help">{t('dialog.optionsHelp')}</p>
          </div>
        )}

        <label className="field-label">{t('reminder.label')}</label>
        <select
          className="input"
          value={reminder ?? ''}
          onChange={(e) => setReminder(e.target.value === '' ? null : Number(e.target.value))}
        >
          {REMINDERS.map((r) => (
            <option key={r ?? 'none'} value={r ?? ''}>
              {reminderText(r)}
            </option>
          ))}
        </select>

        <label className="field-label">{t('dialog.description')}</label>
        <textarea
          className="input"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <label className="field-label">{t('dialog.attachments')}</label>
        {attachments === null ? (
          <p className="ev-attachment-note">
            {loading ? t('common:status.loading') : t('dialog.attachmentsUnread')}
          </p>
        ) : (
          <>
            <EventAttachments accountId={accountId} attachments={attachments} onChange={setAttachments} />
            {guests.length > 0 && attachments.some((a) => a.fileId && !isShared(a)) && (
              <label className="share-check ev-attachment-share">
                <input
                  type="checkbox"
                  checked={shareFiles}
                  onChange={(e) => setShareFiles(e.target.checked)}
                />
                {t('dialog.shareFiles')}
              </label>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

const isShared = (a: EventAttachment): boolean => !!a.sharedTypes?.split(',').includes('3')

/** The attachments with a public link (view only) for those not shared yet; one that can't be stays as it was */
async function shareWithInvitees(accountId: string, list: EventAttachment[]): Promise<EventAttachment[]> {
  const out: EventAttachment[] = []
  for (const a of list) {
    if (!a.fileId || isShared(a)) {
      out.push(a)
      continue
    }
    try {
      const share = await nextcloud(accountId).share(
        a.name,
        { shareType: ShareType.Link },
        { permissions: 1 }
      )
      out.push(share.url ? { ...a, url: share.url, sharedTypes: '3' } : a)
    } catch (err) {
      showToast(
        tr('calendar:dialog.shareFailed', {
          name: baseName(a),
          error: err instanceof Error ? err.message : String(err)
        }),
        'error'
      )
      out.push(a)
    }
  }
  return out
}

/** People to invite: users of this server, found as you type, or email addresses */
export function GuestPicker({
  accountId,
  guests,
  onChange,
  onError
}: {
  accountId: string
  guests: Guest[]
  onChange: (guests: Guest[]) => void
  onError: (message: string | null) => void
}) {
  const { t } = useTranslation('calendar')
  const [query, setQuery] = useState('')
  const { people } = usePeopleSearch(accountId, query)
  const contacts = useContactSearch(accountId, query)
  const taken = new Set(guests.map((g) => g.email.toLowerCase()))
  const matches = query.trim() ? people.filter((p) => !guests.some((g) => g.userId === p.id)).slice(0, 6) : []
  // People from your contacts, by each of their addresses; users of the server are listed above
  const userEmails = new Set(matches.map((p) => p.subline?.toLowerCase()).filter(Boolean))
  const contactMatches = contacts
    .flatMap((c) => c.emails.map((e) => ({ name: c.name, email: e.value, type: e.type, photo: c.photo })))
    .filter((c) => !taken.has(c.email.toLowerCase()) && !userEmails.has(c.email.toLowerCase()))
    .slice(0, 6)
  // The company directories of Microsoft accounts, after your contacts
  const directoryMatches = useMsSuggestions(
    accountId,
    query,
    new Set<string>([
      ...taken,
      ...([...userEmails].filter(Boolean) as string[]),
      ...contactMatches.map((c) => c.email.toLowerCase())
    ]),
    5
  )
  const email = EMAIL.test(query.trim()) && !taken.has(query.trim().toLowerCase()) ? query.trim() : null

  const addUser = async (id: string, name: string): Promise<void> => {
    setQuery('')
    const invitee = await inviteeFor(accountId, id, name)
    if (!invitee) {
      onError(t('dialog.noAddress', { name }))
      return
    }
    onError(null)
    if (!taken.has(invitee.email.toLowerCase())) onChange([...guests, { ...invitee, userId: id }])
  }

  return (
    <div className="guest-picker">
      {guests.length > 0 && (
        <div className="guest-chips">
          {guests.map((g) => (
            <span key={g.email} className="guest-chip" title={g.email}>
              <Avatar accountId={accountId} userId={g.userId} name={g.name || g.email} size={20} />
              {g.name || g.email}
              <button
                title={t('dialog.dontInvite', { name: g.name || g.email })}
                onClick={() => onChange(guests.filter((x) => x !== g))}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        className="input"
        placeholder={t('dialog.guestPlaceholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (matches[0]) void addUser(matches[0].id, matches[0].name)
          else if (contactMatches[0]) {
            onChange([...guests, { name: contactMatches[0].name, email: contactMatches[0].email }])
            setQuery('')
          } else if (directoryMatches[0]) {
            onChange([...guests, { name: directoryMatches[0].name ?? '', email: directoryMatches[0].email }])
            setQuery('')
          } else if (email) {
            onChange([...guests, { name: '', email }])
            setQuery('')
          }
        }}
      />
      {(matches.length > 0 || contactMatches.length > 0 || directoryMatches.length > 0 || email) && (
        <div className="guest-results">
          {matches.map((p) => (
            <button
              key={p.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void addUser(p.id, p.name)}
            >
              <Avatar accountId={accountId} userId={p.id} name={p.name} size={24} />
              <span>{p.name}</span>
              {p.subline && <span className="sub">{p.subline}</span>}
            </button>
          ))}
          {contactMatches.map((c) => (
            <button
              key={c.email}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange([...guests, { name: c.name, email: c.email }])
                setQuery('')
              }}
            >
              {c.photo ? (
                <span className="avatar" style={{ width: 24, height: 24 }}>
                  <img src={c.photo} alt="" draggable={false} />
                </span>
              ) : (
                <Avatar accountId={accountId} name={c.name} size={24} />
              )}
              <span>{c.name}</span>
              <span className="sub">
                {c.email}
                {c.type ? ` · ${c.type}` : ''}
              </span>
            </button>
          ))}
          {directoryMatches.map((c) => (
            <button
              key={c.email}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange([...guests, { name: c.name ?? '', email: c.email }])
                setQuery('')
              }}
            >
              <Avatar accountId={accountId} name={c.name || c.email} size={24} />
              <span>{c.name || c.email}</span>
              <span className="sub">
                {c.email}
                {c.title ? ` · ${c.title}` : ''}
              </span>
            </button>
          ))}
          {email &&
            !contactMatches.some((c) => c.email.toLowerCase() === email.toLowerCase()) &&
            !directoryMatches.some((c) => c.email.toLowerCase() === email.toLowerCase()) && (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange([...guests, { name: '', email }])
                  setQuery('')
                }}
              >
                <span>{t('dialog.inviteEmail', { email })}</span>
                <span className="sub">{t('dialog.byEmail')}</span>
              </button>
            )}
        </div>
      )}
    </div>
  )
}
