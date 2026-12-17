import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  CalendarDays,
  ClipboardCopy,
  Clock,
  Copy,
  ExternalLink,
  LayoutDashboard,
  Lock,
  MapPin,
  MessageSquare,
  Pencil,
  Repeat,
  Trash2,
  Video
} from 'lucide-react'
import { placeOf, type Answer, type EventPerson } from '@renderer/lib/caldav'
import { isMsHref } from '@renderer/lib/graph-map'
import { eventMapLink } from '@renderer/lib/places'
import { usePrefs } from '@renderer/store/prefs'
import { formatDate, formatEventTime, reminderText } from '@renderer/lib/calendar-time'
import { fold, type Person } from '@renderer/lib/people'
import { setApp, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useCall } from '@renderer/store/call'
import { findEvent, joinEventCall, nextcloudCalendarUrl, openEventChat } from '@renderer/sync/calendar'
import { answerInvitation, moveEvent } from '@renderer/sync/calendar-edit'
import { deleteInBackground } from '@renderer/sync/event-jobs'
import { removalTells } from '@renderer/sync/event-actions'
import { openMeetingHub } from '@renderer/sync/meeting-hub'
import { copyMeetingInfo, copyMeetingLink, eventMeetingInfo } from '@renderer/sync/meeting-info'
import { loadDirectory } from '@renderer/sync/people'
import { Avatar } from '../common/Avatar'
import { Linkified } from '../common/Linkified'
import { FileTypeIcon } from '../channel/Attachments'
import { openInNextcloud } from '@renderer/sync/files'
import { openContactCard, openProfileCard } from '../common/ProfileCard'
import { AliasHint } from './AliasHint'
import { mayAnswer, mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { canModerate } from '@renderer/sync/moderation'
import { RoomType } from '@shared/talk-types'
import { GuestPassword } from '../calls/MeetingPassword'

// A calendar event in the side panel: when and where, its call and chat, your answer, and who is
// coming.

/** An answer's label (a key of calendar:rsvp) and look */
export const ANSWER_LABEL: Record<
  Answer,
  { label: 'yes' | 'maybe' | 'no' | 'noAnswer' | 'delegated'; className: string }
> = {
  ACCEPTED: { label: 'yes', className: 'ans-yes' },
  TENTATIVE: { label: 'maybe', className: 'ans-maybe' },
  DECLINED: { label: 'no', className: 'ans-no' },
  'NEEDS-ACTION': { label: 'noAnswer', className: 'ans-waiting' },
  DELEGATED: { label: 'delegated', className: 'ans-waiting' }
}

const CHOICES: Answer[] = ['ACCEPTED', 'TENTATIVE', 'DECLINED']

export function EventPanel({ accountId, eventId }: { accountId: string; eventId: string }) {
  const { t } = useTranslation(['calendar', 'common'])
  // Re-render when events reload, so the panel follows changes made elsewhere
  useCalendar((s) => s.accounts[accountId])
  const event = findEvent(accountId, eventId)
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const external = useCalendar((s) => s.accounts[accountId]?.external)
  const microsoft = useCalendar((s) => s.accounts[accountId]?.microsoft)
  const calendar = [...(calendars ?? []), ...(external ?? []), ...(microsoft ?? [])].find(
    (c) => c.href === event?.calendarHref
  )
  const roomName = useApp((s) =>
    event?.talkToken ? s.accounts[accountId]?.rooms[event.talkToken]?.displayName : undefined
  )
  // The conversation's moderators see the password guests need
  const moderator = useApp((s) =>
    event?.talkToken ? canModerate(s.accounts[accountId]?.rooms[event.talkToken]) : false
  )
  const guestsPossible = useApp((s) => {
    const type = event?.talkToken ? s.accounts[accountId]?.rooms[event.talkToken]?.type : undefined
    return type === RoomType.Public || type === RoomType.Group
  })
  const self = useApp((s) => s.accounts[accountId]?.user)
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl)
  const inCall = useCall(
    (s) => !!event?.talkToken && s.active?.accountId === accountId && s.active.token === event.talkToken
  )
  const [people, setPeople] = useState<Person[]>([])
  const [answering, setAnswering] = useState<Answer | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [tellOrganizer, setTellOrganizer] = useState(true)
  /** For a repeating event: answer for this occurrence only, or for all of them */
  const [onlyThis, setOnlyThis] = useState(false)
  const [moving, setMoving] = useState(false)
  const access = useCalendarAccess(accountId)
  const mapService = usePrefs((s) => s.mapService)

  useEffect(() => {
    void loadDirectory(accountId)
      .then((d) => setPeople(d.people))
      .catch(() => undefined)
  }, [accountId])
  useEffect(() => {
    setConfirmDelete(false)
    setTellOrganizer(true)
    setOnlyThis(false)
  }, [eventId])

  if (!event) {
    return (
      <div className="empty-state">
        <p>{t('panel.gone')}</p>
      </div>
    )
  }

  /** The server user behind an invited email address, for their profile picture */
  const userIdOf = (p: EventPerson): string | undefined => {
    if (p.isMe) return self?.id
    const email = p.email?.toLowerCase()
    const name = fold(p.name)
    return people.find((u) => (email && u.subline?.toLowerCase() === email) || fold(u.name) === name)?.id
  }

  const place = placeOf(event)
  const mapUrl = eventMapLink(mapService, event)
  const now = Date.now()
  const live = event.start - 10 * 60_000 <= now && now < event.end
  const invited = dedupe([...(event.organizer ? [event.organizer] : []), ...event.attendees])
  const yes = invited.filter((p) => p === event.organizer || p.answer === 'ACCEPTED').length
  const mine = !event.organizer || event.organizer.isMe
  const canEdit = !!calendar?.writable && mine && mayChange(access)
  // Any event of a calendar you can change can go; someone else's meeting is removed from it
  const canRemove = !!calendar?.writable && mayChange(access)
  // Removing someone else's meeting tells its organizer you declined, where it would, unless unticked
  const tells = !mine && removalTells(accountId, event)
  const answer = answering ?? event.myAnswer
  // Events move between the user's own calendars (Nextcloud moves only within one owner's)
  const own = (calendars ?? []).filter((c) => c.writable && !c.sharedBy)
  const movable = !!calendar && own.includes(calendar) && own.length > 1 && mayChange(access)

  // Gone at once (the panel closes), with Undo for a few seconds before it's deleted
  const remove = (onlyThis: boolean): void =>
    deleteInBackground(accountId, event, onlyThis, !tells || tellOrganizer)

  const respond = async (a: Answer): Promise<void> => {
    // The other occurrences of a series may have another answer than this one
    if ((a === event.myAnswer && (onlyThis || !event.recurrenceId)) || answering) return
    setAnswering(a)
    await answerInvitation(accountId, event, a, onlyThis)
    setAnswering(null)
  }

  const move = async (href: string): Promise<void> => {
    if (href === event.calendarHref || moving) return
    setMoving(true)
    await moveEvent(accountId, event, href)
    setMoving(false)
  }

  return (
    <div className="rhs-body event-panel">
      <h3 className="event-title">{event.title}</h3>

      <div className="event-meta">
        <div>
          <Clock size={16} />
          <span>
            {formatDate(event.start, { weekday: 'short' })} · {formatEventTime(event)}
          </span>
        </div>
        {event.recurrenceId && (
          <div>
            <Repeat size={16} />
            <span>{t('panel.repeating')}</span>
          </div>
        )}
        {calendar && (
          <div>
            <CalendarDays size={16} />
            {movable ? (
              <label className="event-calendar movable" style={{ ['--c' as string]: calendar.color }}>
                <select
                  className="input"
                  aria-label={t('io.calendar')}
                  title={event.recurrenceId ? t('panel.movesEvery') : t('panel.move')}
                  value={calendar.href}
                  disabled={moving}
                  onChange={(e) => void move(e.target.value)}
                >
                  {own.map((c) => (
                    <option key={c.href} value={c.href}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="event-calendar" style={{ ['--c' as string]: calendar.color }}>
                {calendar.name}
                {(calendar.source || calendar.subscription) && (
                  <span className="event-calendar-note">
                    {[
                      ...(calendar.source && calendar.source.name !== calendar.name
                        ? [calendar.source.name]
                        : []),
                      ...(calendar.subscription ? [t('panel.subscription')] : []),
                      calendar.writable ? 'Microsoft' : t('sidebar.readOnly')
                    ].join(' · ')}
                  </span>
                )}
                {calendar.sharedBy && (
                  <span className="event-calendar-note">
                    {calendar.federated
                      ? calendar.writable
                        ? t('calendar.shared.remoteEdit')
                        : t('calendar.shared.remoteView')
                      : calendar.writable
                        ? t('calendar.shared.noteEdit', { owner: calendar.sharedBy })
                        : t('calendar.shared.noteView', { owner: calendar.sharedBy })}
                  </span>
                )}
              </span>
            )}
          </div>
        )}
        {event.privacy && (
          <div className="event-privacy">
            <Lock size={16} />
            <span>
              {calendar?.source || isMsHref(event.calendarHref)
                ? t('privacy.eventPrivate')
                : event.privacy === 'busy'
                  ? t('privacy.eventBusy')
                  : t('privacy.eventHidden')}
            </span>
          </div>
        )}
        {(place || mapUrl) && (
          <div className="event-place">
            <MapPin size={16} />
            <span>
              {place && <Linkified text={place} />}
              {mapUrl && (
                <button
                  type="button"
                  className="link-btn event-map-link"
                  title={mapUrl}
                  onClick={() => void window.hubbub.app.openExternal(mapUrl)}
                >
                  {t('panel.openInMap')}
                </button>
              )}
            </span>
          </div>
        )}
        {event.talkToken && roomName && (
          <div>
            <MessageSquare size={16} />
            <span>{roomName}</span>
          </div>
        )}
        {event.reminders.length > 0 && (
          <div>
            <Bell size={16} />
            <span>{event.reminders.map(reminderText).join(', ')}</span>
          </div>
        )}
      </div>

      {event.talkToken && (
        <div className="event-actions">
          {inCall ? (
            <span className="cal-in-call">{t('panel.inCall')}</span>
          ) : (
            <button
              className={`ev-btn join${live ? ' live' : ''}`}
              onClick={() => joinEventCall(accountId, event)}
            >
              <Video size={16} /> {t('menu.joinCall')}
            </button>
          )}
          {
            <button
              className="ev-btn light"
              title={roomName ? undefined : t('panel.notInConversation')}
              onClick={() => openEventChat(accountId, event)}
            >
              <MessageSquare size={16} /> {t('panel.openChat')}
            </button>
          }
        </div>
      )}

      {event.onlineMeeting && !event.talkToken && (
        <div className="event-actions">
          <button
            className={`ev-btn join${live ? ' live' : ''}`}
            title={event.onlineMeeting.url}
            onClick={() => void window.hubbub.app.openExternal(event.onlineMeeting!.url)}
          >
            <Video size={16} /> {t('menu.joinService', { service: event.onlineMeeting.service })}
          </button>
        </div>
      )}

      <div className="event-actions">
        <button
          className="ev-btn light"
          title={t('panel.hubHelp')}
          onClick={() => openMeetingHub(accountId, event)}
        >
          <LayoutDashboard size={16} /> {t('panel.openHub')}
        </button>
      </div>

      {(event.talkToken || event.onlineMeeting) && (
        <div className="event-actions event-copy">
          <button
            className="ev-btn light"
            onClick={() => copyMeetingLink(eventMeetingInfo(accountId, event))}
          >
            <Copy size={16} /> {t('panel.copyLink')}
          </button>
          <button
            className="ev-btn light"
            title={t('panel.copyDetailsHelp')}
            onClick={() => copyMeetingInfo(eventMeetingInfo(accountId, event))}
          >
            <ClipboardCopy size={16} /> {t('menu.copyDetails')}
          </button>
        </div>
      )}

      {event.talkToken && moderator && guestsPossible && (
        <div className="event-section">
          <div className="event-label">{t('dialog.guestPassword')}</div>
          <GuestPassword accountId={accountId} token={event.talkToken} event={event} editable />
        </div>
      )}

      {event.myAnswer && (
        <div className="event-section">
          <div className="event-label">{t('menu.answer')}</div>
          {event.recurrenceId && (
            <div className="event-scope" role="radiogroup" aria-label={t('panel.answerFor')}>
              <button role="radio" aria-checked={!onlyThis} onClick={() => setOnlyThis(false)}>
                {t('panel.allOccurrences')}
              </button>
              <button role="radio" aria-checked={onlyThis} onClick={() => setOnlyThis(true)}>
                {t('menu.onlyOn', { date: formatDate(event.start, { weekday: 'short' }) })}
              </button>
            </div>
          )}
          <div className="event-rsvp" role="radiogroup" aria-label={t('menu.answer')}>
            {CHOICES.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={answer === c}
                className={[
                  answer === c ? `on ${ANSWER_LABEL[c].className}` : '',
                  answering === c ? 'busy' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={!!answering || !mayAnswer(access)}
                title={mayAnswer(access) ? undefined : t('panel.viewOnly')}
                onClick={() => void respond(c)}
              >
                {t(`rsvp.${ANSWER_LABEL[c].label}`)}
              </button>
            ))}
          </div>
          {event.myAnswer === 'NEEDS-ACTION' && event.organizer && (
            <p className="event-hint">{t('panel.waiting', { name: event.organizer.name })}</p>
          )}
        </div>
      )}

      {invited.length > 0 && (
        <div className="event-section">
          <div className="event-label">
            {t('sidebar.invited', { count: invited.length })}
            {yes ? ` · ${t('panel.yesCount', { count: yes })}` : ''}
          </div>
          <div className="event-people">
            {invited.map((p) => {
              const status = p === event.organizer ? null : ANSWER_LABEL[p.answer ?? 'NEEDS-ACTION']
              return (
                <div key={p.email ?? p.name} className="event-person">
                  <Avatar
                    accountId={accountId}
                    userId={userIdOf(p)}
                    name={p.name || p.email || '?'}
                    size={24}
                  />
                  <span
                    className={`event-person-name${userIdOf(p) || p.email ? ' profile-link' : ''}`}
                    title={p.email}
                    onClick={(e) => {
                      const id = userIdOf(p)
                      if (id) openProfileCard(accountId, id, p.name || id, e.currentTarget)
                      else if (p.email) openContactCard(accountId, p.email, p.name, e.currentTarget)
                    }}
                  >
                    {p.name || p.email}
                    {p.isMe && ` ${t('panel.you')}`}
                  </span>
                  <span className={`event-person-answer ${status ? status.className : 'ans-yes'}`}>
                    {status ? t(`rsvp.${status.label}`) : t('answer.organizer')}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {event.description && (
        <div className="event-section">
          <div className="event-label">{t('dialog.description')}</div>
          <p className="event-description">
            <Linkified text={event.description} />
          </p>
        </div>
      )}

      {!!event.attachments?.length && (
        <div className="event-section">
          <div className="event-label">{t('dialog.attachments')}</div>
          <div className="ev-attachments">
            {event.attachments.map((a) => {
              const name = a.name.split('/').pop() || a.name
              return (
                <div key={a.fileId ?? a.url} className="ev-attachment">
                  <span className="file-icon">
                    <FileTypeIcon mime={a.mime} />
                  </span>
                  <button
                    className="ev-attachment-name"
                    title={t('attachments.open', { name })}
                    onClick={() =>
                      server && a.url.startsWith(server)
                        ? openInNextcloud(accountId, a.url)
                        : void window.hubbub.app.openExternal(a.url)
                    }
                  >
                    {name}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <AliasHint accountId={accountId} event={event} />

      {canRemove && !confirmDelete && (
        <div className="event-actions">
          {canEdit && (
            <button
              className="ev-btn light"
              onClick={() => setApp({ modal: { type: 'event-edit', accountId, eventId: event.id } })}
            >
              <Pencil size={15} /> {t('common:actions.edit')}
            </button>
          )}
          <button className="ev-btn light danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={15} /> {mine ? t('common:actions.delete') : t('panel.remove')}
          </button>
        </div>
      )}
      {confirmDelete && (
        <div className="event-confirm">
          <span>
            {mine
              ? event.recurrenceId
                ? t('panel.deleteWhich')
                : event.attendees.length
                  ? t('panel.deleteTold')
                  : t('menu.deleteEvent')
              : event.recurrenceId
                ? t('panel.removeWhich')
                : t('panel.removeConfirm')}
          </span>
          {tells && (
            <label className="perm-row event-confirm-tell">
              <input
                type="checkbox"
                checked={tellOrganizer}
                onChange={(e) => setTellOrganizer(e.target.checked)}
              />
              {t('menu.tellOrganizer', { name: event.organizer?.name || event.organizer?.email || '' })}
            </label>
          )}
          <div className="event-actions">
            {event.recurrenceId && (
              <button className="ev-btn danger-solid" onClick={() => remove(true)}>
                {t('panel.thisOne')}
              </button>
            )}
            <button className="ev-btn danger-solid" onClick={() => remove(false)}>
              {event.recurrenceId
                ? t('panel.allOfThem')
                : mine
                  ? t('common:actions.delete')
                  : t('menu.removeConfirm')}
            </button>
            <button className="ev-btn light" onClick={() => setConfirmDelete(false)}>
              {t('common:actions.cancel')}
            </button>
          </div>
        </div>
      )}

      {!calendar?.source && (
        <button
          className="cal-side-link dark"
          onClick={() => void window.hubbub.app.openExternal(nextcloudCalendarUrl(accountId, event.start))}
        >
          <ExternalLink size={14} /> {t('menu.openNextcloud')}
        </button>
      )}
    </div>
  )
}

/**
 * Everyone once, the organizer first (usually also an attendee); you once too, with the answer you
 * gave, when you're listed at several addresses
 */
export function dedupe(people: EventPerson[]): EventPerson[] {
  const seen = new Map<string, number>()
  const out: EventPerson[] = []
  for (const p of people) {
    const key = p.isMe ? ' me' : (p.email ?? p.name).toLowerCase()
    const at = seen.get(key)
    if (at === undefined) {
      seen.set(key, out.length)
      out.push(p)
    } else if (p.isMe && out[at].answer === 'NEEDS-ACTION' && p.answer && p.answer !== 'NEEDS-ACTION') {
      out[at] = p
    }
  }
  return out
}
