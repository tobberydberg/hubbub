import { isMsHref } from '@renderer/lib/graph-map'
import { useMsShown } from '@renderer/sync/microsoft'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlignLeft,
  Bell,
  ChevronDown,
  Clock,
  Lock,
  MapPin,
  Paperclip,
  Repeat as RepeatIcon,
  Search,
  UserPlus,
  Video,
  X
} from 'lucide-react'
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
import { hasFeature, setApp, useApp, type ModalState } from '@renderer/store/app'
import { attachmentsOf, placeOf, type EventAttachment, type Geo, type Privacy } from '@renderer/lib/caldav'
import { useDropTarget } from '../common/drop'
import { emailsOf } from '@renderer/sync/person'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { findEvent } from '@renderer/sync/calendar'
import { inviteeFor, organizerFor } from '@renderer/sync/calendar-edit'
import { formOf, isShared, saveInBackground } from '@renderer/sync/event-jobs'
import type { EventForm } from '@renderer/lib/event-jobs'
import { generatePassword, passwordsForced } from '@renderer/sync/meeting-password'
import { passwordProblem } from '@renderer/lib/meeting-password'
import { usePeopleSearch } from '@renderer/sync/people'
import { useContactSearch } from '@renderer/sync/contacts'
import { useMsSuggestions } from '@renderer/sync/ms-directory'
import { Avatar } from '../common/Avatar'
import { Modal, Toggle } from '../common/Modal'
import { anchorFrom, Menu, MenuItem, type Anchor } from '../common/Menu'
import type { FoundPlace } from '@shared/ipc'
import { errorText } from '@renderer/lib/connection'
import { isCustom, repeatLabel, RepeatEditor, RepeatMenu } from './RepeatEditor'
import { FindATime } from './FindATime'
import { RoomPicker } from './RoomPicker'
import { EventAttachments } from './EventAttachments'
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
  const { t, i18n } = useTranslation(['calendar', 'common'])
  const { accountId } = modal
  const existing = modal.eventId ? findEvent(accountId, modal.eventId) : undefined
  // A Microsoft event isn't stored as iCalendar: there's nothing to read, and Graph keeps what isn't sent
  const ms365 = !!existing && isMsHref(existing.href)
  const template = existing ? undefined : modal.template
  // Opened again after saving failed: everything as it was typed
  const [restored] = useState(() => (modal.restore ? formOf(modal.restore) : undefined))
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
  const [title, setTitle] = useState(restored?.title ?? existing?.title ?? template?.title ?? '')
  const [allDay, setAllDay] = useState(restored?.allDay ?? existing?.allDay ?? modal.allDay ?? false)
  const [startDate, setStartDate] = useState(restored?.startDate ?? dateInput(initial.start))
  const [startTime, setStartTime] = useState(restored?.startTime ?? timeInput(initial.start))
  const [endDate, setEndDate] = useState(restored?.endDate ?? dateInput(initial.end))
  const [endTime, setEndTime] = useState(restored?.endTime ?? timeInput(initial.end))
  // A Microsoft event's repeating is kept as it is (Hubbub doesn't read Graph's rules back). Any other
  // event's is kept too until the stored event is read: the occurrence on screen doesn't carry the rule,
  // and "none" would take the series apart
  const [repeat, setRepeat] = useState<Repeat>(restored ? restored.repeat : existing ? 'keep' : null)
  // The full repeat editor shows below the buttons (a rule the quick choices don't cover, or Custom)
  const [repeatOpen, setRepeatOpen] = useState(() => !!restored && isCustom(restored.repeat, initial.start))
  // One of the small buttons' menus: Repeat, Calendar or Reminder
  const [menu, setMenu] = useState<{ kind: 'repeat' | 'calendar' | 'reminder'; anchor: Anchor } | null>(null)
  const [calendarHref, setCalendarHref] = useState(
    restored?.calendarHref ?? existing?.calendarHref ?? template?.calendarHref ?? ''
  )
  // The place as typed: an event whose location is only its call's link has none here (and keeps the link)
  const [location, setLocation] = useState(
    restored?.location ?? (existing ? (placeOf(existing) ?? '') : (template?.location ?? ''))
  )
  // Where the place is on the map, once picked from OpenStreetMap's search; typing in the place forgets it
  const [geo, setGeo] = useState<Geo | null>(restored ? restored.geo : (existing?.geo ?? null))
  const placeLookup = usePrefs((s) => s.placeLookup)
  const [found, setFound] = useState<{
    anchor: Anchor
    query: string
    places?: FoundPlace[]
    error?: string
  } | null>(null)
  const [description, setDescription] = useState(
    restored?.description ?? existing?.description ?? template?.description ?? ''
  )
  const [reminder, setReminder] = useState<number | null>(
    restored
      ? restored.reminder
      : existing
        ? (existing.reminders[0] ?? null)
        : template
          ? template.reminder
          : 10
  )
  const [guests, setGuests] = useState<Guest[]>(
    restored?.guests ??
      existing?.attendees.filter((a) => !a.isMe && a.email).map((a) => ({ name: a.name, email: a.email! })) ??
      template?.attendees ??
      []
  )
  // A new event starts with a Talk conversation when that's chosen (Settings → Calendar)
  const [withTalk, setWithTalk] = useState(
    () => restored?.withTalk ?? (!existing && usePrefs.getState().eventTalk)
  )
  // The password guests need to join the Talk conversation by its link; required where the server says
  const [talkPassword, setTalkPassword] = useState(restored?.talkPassword ?? '')
  const [passwordInInvite, setPasswordInInvite] = useState(restored?.passwordInInvite ?? false)
  const forced = useApp((s) => passwordsForced(s.accounts[accountId]))
  // The password field asked for with the lock button (always there where the server wants a password)
  const [passwordOpen, setPasswordOpen] = useState(!!restored?.talkPassword)
  const [loading, setLoading] = useState(!!existing && !ms365 && !restored)
  // The stored event couldn't be read (offline, or the server didn't answer): what only it knows (its
  // repeating, attachments and invitation options) can't be changed here, and is saved as it is
  const [unread, setUnread] = useState(restored?.unread ?? false)
  // Outlook's meeting options; allowed unless the stored meeting says otherwise
  const [forwarding, setForwarding] = useState(restored?.forwarding ?? true)
  const [proposals, setProposals] = useState(restored?.proposals ?? true)
  // Files attached; null while the stored event is read
  const [attachments, setAttachments] = useState<EventAttachment[] | null>(
    restored ? restored.attachments : existing && !ms365 ? null : []
  )
  const [shareFiles, setShareFiles] = useState(restored?.shareFiles ?? true)
  // Who sees it when the calendar is shared: written only when it changes (a new event's when not Show all)
  const [privacy, setPrivacy] = useState<Privacy>(restored?.privacy ?? existing?.privacy ?? 'public')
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
    if (!existing || ms365 || restored) return
    let alive = true
    window.hubbub
      .calendarObject(accountId, { method: 'GET', href: existing.href })
      .then((res) => {
        if (!alive) return
        if (res.status === 200) {
          const { master } = parseStored(res.body)
          const stored = repeatOf(master)
          setRepeat(stored)
          setRepeatOpen(isCustom(stored, existing.start))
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
  // A Talk conversation is for events in Nextcloud's calendars (a Microsoft one has Teams)
  const talkOffered = talkSupported && !existing?.talkToken && !isMsHref(calendarHref)
  const makingTalk = talkOffered && withTalk
  const passwordIssue = makingTalk && talkPassword ? passwordProblem(talkPassword) : null
  const needsPassword = makingTalk && forced && !talkPassword
  const passwordShown = makingTalk && (forced || passwordOpen)

  // Where the server wants a password, one is made up to start with
  const makePassword = (): void =>
    void generatePassword(accountId).then((pw) => setTalkPassword((p) => p || pw))
  useEffect(() => {
    if (makingTalk && forced && !talkPassword) makePassword()
    // When the conversation is asked for, not as the password is typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makingTalk, forced])
  const calendar = choices.find((c) => c.href === calendarHref)

  // Saved in the background: the form closes at once, and the calendar shows the event pending meanwhile
  const save = (): void => {
    // Not before the stored event is read (Enter in the title gets here too)
    if (!timesValid || loading || !calendarHref || needsEmail || needsPassword || passwordIssue) return
    const whole: EventDraft = {
      title: title.trim(),
      start,
      end,
      allDay,
      location: existing?.location && !location.trim() && !placeOf(existing) ? existing.location : location,
      description,
      reminder,
      repeat,
      attendees: guests.map(({ name, email, room }) => ({ name, email, ...(room ? { room } : {}) })),
      forwarding,
      proposals,
      attachments: attachments ?? undefined,
      privacy: privacy !== (existing?.privacy ?? 'public') ? privacy : undefined,
      geo
    }
    const draft = unread ? keepUnread(whole) : whole
    const form: EventForm = {
      title,
      allDay,
      startDate,
      startTime,
      endDate,
      endTime,
      repeat,
      calendarHref,
      location,
      description,
      reminder,
      guests,
      withTalk,
      talkPassword,
      passwordInInvite,
      forwarding,
      proposals,
      attachments,
      shareFiles,
      unread,
      privacy,
      geo
    }
    const started = saveInBackground(
      accountId,
      {
        calendarHref,
        draft,
        existing,
        withTalk: makingTalk,
        talkParticipants: guests.flatMap((g) => (g.userId ? [g.userId] : [])),
        talkPassword: makingTalk && talkPassword ? talkPassword : undefined,
        passwordInInvite
      },
      {
        // Invitees can open the files only when they're shared with them (by link, as Nextcloud Calendar does)
        share: attachments && guests.length && shareFiles ? attachments : null,
        form,
        replaces: modal.restore
      }
    )
    if (started) close()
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

  const openMenu = (kind: 'repeat' | 'calendar' | 'reminder') => (e: React.MouseEvent<HTMLElement>) =>
    setMenu({ kind, anchor: anchorFrom(e.currentTarget) })

  // The place's address looked up with OpenStreetMap, when asked (Enter or the button; never as you type)
  const searchPlace = (field: HTMLElement | null): void => {
    const query = location.trim()
    if (!placeLookup || !field || query.length < 3) return
    const anchor = anchorFrom(field)
    setFound({ anchor, query })
    window.hubbub
      .searchPlaces(query, i18n.resolvedLanguage ?? 'en')
      .then((places) => setFound((f) => (f?.query === query ? { ...f, places } : f)))
      .catch((err: unknown) => setFound((f) => (f?.query === query ? { ...f, error: errorText(err) } : f)))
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
              !timesValid || loading || !calendarHref || needsEmail || needsPassword || !!passwordIssue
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
          aria-label={t('dialog.title')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />

        <div className="ev-line ev-when">
          <Clock size={16} className="ev-line-icon" aria-hidden />
          <div className="ev-when-body">
            <div className="ev-when-times">
              <input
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
              <span className="ev-when-dash" aria-hidden>
                –
              </span>
              {!allDay && (
                <input
                  className="input"
                  type="time"
                  aria-label={t('dialog.endTime')}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              )}
              <input
                className="input"
                type="date"
                aria-label={t('dialog.endDate')}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <label className="ev-allday">
              {t('eventTime.allDay')}
              <Toggle
                on={allDay}
                onChange={(v) => {
                  setAllDay(v)
                  if (!v && startDate === endDate && startTime === endTime)
                    setEndTime(timeInput(start + 3_600_000))
                }}
              />
            </label>
          </div>
        </div>
        {!timesValid && <p className="error-text ev-indent">{t('dialog.endBeforeStart')}</p>}

        <div className="ev-chips ev-indent">
          <button
            type="button"
            className="ev-chip"
            aria-haspopup="menu"
            aria-label={`${t('repeat.label')}: ${repeatLabel(repeat, start)}`}
            disabled={loading || unread}
            onClick={openMenu('repeat')}
          >
            <RepeatIcon size={14} aria-hidden />
            <span className="ev-chip-label">{repeatLabel(repeat, start)}</span>
            <ChevronDown size={14} aria-hidden />
          </button>
          <button
            type="button"
            className="ev-chip"
            aria-haspopup="menu"
            aria-label={`${t('io.calendar')}: ${calendar?.name ?? ''}`}
            title={choices.length < 2 ? calendar?.name : undefined}
            disabled={choices.length < 2}
            onClick={openMenu('calendar')}
          >
            <span className="cal-dot" style={{ background: calendar?.color ?? 'var(--button-bg)' }} />
            <span className="ev-chip-label">{calendar?.name ?? t('io.calendar')}</span>
            {choices.length > 1 && <ChevronDown size={14} aria-hidden />}
          </button>
          <button
            type="button"
            className="ev-chip"
            aria-haspopup="menu"
            aria-label={`${t('reminder.label')}: ${reminderText(reminder)}`}
            onClick={openMenu('reminder')}
          >
            <Bell size={14} aria-hidden />
            <span className="ev-chip-label">{reminderText(reminder)}</span>
            <ChevronDown size={14} aria-hidden />
          </button>
        </div>
        {repeat === 'keep' && !loading && !unread && <p className="help ev-indent">{t('repeat.keepHelp')}</p>}
        {repeatOpen && (
          <div className="ev-indent">
            <RepeatEditor value={repeat} start={start} onChange={setRepeat} />
          </div>
        )}
        {unread && <p className="help ev-indent">{t('dialog.unread')}</p>}
        {existing?.recurrenceId && <p className="help ev-indent">{t('dialog.wholeSeries')}</p>}

        <div className="ev-divider" role="separator" />

        {/* Place first, then the Talk conversation and its password for guests: one row, wrapping when narrow */}
        <div className="ev-line ev-place">
          <MapPin size={16} className="ev-line-icon" aria-hidden />
          <div className="ev-place-body">
            <span className="ev-place-field">
              <input
                className="input ev-place-input"
                aria-label={t('dialog.place')}
                placeholder={t('dialog.placePlaceholder')}
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value)
                  setGeo(null)
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !placeLookup || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  searchPlace(e.currentTarget)
                }}
              />
              {placeLookup && (
                <button
                  type="button"
                  className="icon-btn ev-place-search"
                  title={t('dialog.placeSearch')}
                  aria-label={t('dialog.placeSearch')}
                  disabled={location.trim().length < 3}
                  onClick={(e) => searchPlace(e.currentTarget.previousElementSibling as HTMLElement)}
                >
                  <Search size={15} />
                </button>
              )}
            </span>
            {talkOffered && (
              <label className="ev-talk-switch">
                <Video size={16} aria-hidden />
                {t('dialog.talkShort')}
                <Toggle on={withTalk} onChange={setWithTalk} label={t('dialog.talkTitle')} />
              </label>
            )}
            {makingTalk && !passwordShown && (
              <button
                type="button"
                className="ev-chip"
                title={t('dialog.guestPassword')}
                onClick={() => {
                  setPasswordOpen(true)
                  if (!talkPassword) makePassword()
                }}
              >
                <Lock size={13} aria-hidden /> {t('dialog.guestPasswordShort')}
              </button>
            )}
          </div>
        </div>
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
        {passwordShown && (
          <div className="event-form-password ev-indent">
            <div className="ev-password-row">
              <Lock size={14} className="ev-password-lock" aria-hidden />
              <PasswordField
                accountId={accountId}
                value={talkPassword}
                onChange={setTalkPassword}
                required={forced}
              />
              {!forced && (
                <button
                  type="button"
                  className="icon-btn"
                  title={t('dialog.noGuestPassword')}
                  onClick={() => {
                    setPasswordOpen(false)
                    setTalkPassword('')
                    setPasswordInInvite(false)
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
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
          <div className="ev-line">
            <Video size={16} className="ev-line-icon" aria-hidden />
            <p className="help event-form-has-talk">{t('dialog.hasTalk')}</p>
          </div>
        )}

        <div className="ev-line ev-top">
          <UserPlus size={16} className="ev-line-icon" aria-hidden />
          <div className={`ev-guest-drop${personDrop.over ? ' drop-target' : ''}`} {...personDrop.props}>
            <GuestPicker
              accountId={accountId}
              guests={guests}
              onChange={setGuests}
              onError={setError}
              placeholder={t('dialog.invitePlaceholder')}
            />
          </div>
        </div>
        {needsEmail && <p className="error-text ev-indent">{t('dialog.noEmail')}</p>}
        {error && <p className="error-text ev-indent">{error}</p>}
        {guests.length > 0 && organizer && timesValid && (
          <div className="ev-indent">
            <FindATime
              accountId={accountId}
              me={organizer}
              people={guests}
              start={start}
              end={end}
              allDay={allDay}
              onPick={(at) => moveStart(dateInput(at), timeInput(at))}
            />
          </div>
        )}

        <PrivacyChoice value={privacy} onChange={setPrivacy} microsoft={isMsHref(calendarHref)} />

        <div className="ev-line ev-top">
          <AlignLeft size={16} className="ev-line-icon" aria-hidden />
          <textarea
            className="input"
            rows={3}
            aria-label={t('dialog.description')}
            placeholder={t('dialog.description')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="ev-line ev-top">
          <Paperclip size={16} className="ev-line-icon" aria-label={t('dialog.attachments')} />
          <div className="ev-files">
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
        </div>

        {guests.length > 0 && !unread && (
          <div className="invite-options ev-indent">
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
      </div>

      {menu?.kind === 'repeat' && (
        <RepeatMenu
          anchor={menu.anchor}
          value={repeat}
          start={start}
          custom={repeatOpen}
          onChange={setRepeat}
          onCustom={setRepeatOpen}
          onClose={() => setMenu(null)}
        />
      )}
      {found && (
        <Menu anchor={found.anchor} onClose={() => setFound(null)} className="place-results">
          {!found.places && !found.error && (
            <p className="place-results-note">{t('dialog.placeSearching')}</p>
          )}
          {found.error && (
            <p className="place-results-note">{t('dialog.placeFailed', { error: found.error })}</p>
          )}
          {found.places?.length === 0 && (
            <p className="place-results-note">{t('dialog.placeNone', { query: found.query })}</p>
          )}
          {found.places?.map((p) => (
            <MenuItem
              key={`${p.lat},${p.lon},${p.address}`}
              icon={<MapPin size={15} />}
              label={
                <span className="place-result">
                  <span>{p.title}</span>
                  {p.detail && <span className="place-result-detail">{p.detail}</span>}
                </span>
              }
              onClick={() => {
                setLocation(p.address)
                setGeo({ lat: p.lat, lon: p.lon })
                setFound(null)
              }}
            />
          ))}
          <div className="place-attribution">
            {t('dialog.placeBy')}{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => void window.hubbub.app.openExternal('https://www.openstreetmap.org/copyright')}
            >
              {t('dialog.placeCopyright')}
            </button>
          </div>
        </Menu>
      )}
      {menu?.kind === 'calendar' && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {choices.map((c) => (
            <MenuItem
              key={c.href}
              icon={<span className="cal-dot" style={{ background: c.color }} />}
              label={c.name}
              hint={c.sharedBy ?? c.source?.name}
              checked={c.href === calendarHref}
              onClick={() => {
                setCalendarHref(c.href)
                setMenu(null)
              }}
            />
          ))}
        </Menu>
      )}
      {menu?.kind === 'reminder' && (
        <Menu anchor={menu.anchor} onClose={() => setMenu(null)}>
          {REMINDERS.map((r) => (
            <MenuItem
              key={r ?? 'none'}
              label={reminderText(r)}
              checked={r === reminder}
              onClick={() => {
                setReminder(r)
                setMenu(null)
              }}
            />
          ))}
        </Menu>
      )}
    </Modal>
  )
}

/**
 * Who sees the event when its calendar is shared: everything, the time as busy, or nothing (Nextcloud's
 * rule, as its web calendar has it). A Microsoft calendar has Outlook's Private, one choice for both.
 */
function PrivacyChoice({
  value,
  onChange,
  microsoft
}: {
  value: Privacy
  onChange: (value: Privacy) => void
  microsoft: boolean
}) {
  const { t } = useTranslation('calendar')
  const choices: Privacy[] = microsoft ? ['public', 'busy'] : ['public', 'busy', 'hidden']
  const shown: Privacy = microsoft && value === 'hidden' ? 'busy' : value
  const label = (p: Privacy): string => (microsoft && p === 'busy' ? t('privacy.private') : t(`privacy.${p}`))
  return (
    <div className="ev-line ev-top ev-privacy">
      <Lock size={16} className="ev-line-icon" aria-hidden />
      <div className="ev-privacy-body">
        <div className="ev-privacy-row">
          <span id="ev-privacy-label">{t('privacy.label')}</span>
          <div className="event-scope ev-privacy-choice" role="radiogroup" aria-labelledby="ev-privacy-label">
            {choices.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={shown === p}
                onClick={() => onChange(p)}
              >
                {label(p)}
              </button>
            ))}
          </div>
        </div>
        <p className="help">
          {microsoft
            ? t(shown === 'public' ? 'privacy.msHelp.public' : 'privacy.msHelp.busy')
            : t(`privacy.help.${shown}`)}
        </p>
      </div>
    </div>
  )
}

/** People to invite: users of this server, found as you type, or email addresses */
export function GuestPicker({
  accountId,
  guests,
  onChange,
  onError,
  placeholder
}: {
  accountId: string
  guests: Guest[]
  onChange: (guests: Guest[]) => void
  onError: (message: string | null) => void
  placeholder?: string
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
        placeholder={placeholder ?? t('dialog.guestPlaceholder')}
        aria-label={placeholder ?? t('dialog.guestPlaceholder')}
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
