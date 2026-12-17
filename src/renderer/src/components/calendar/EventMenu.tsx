import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useHasTalk } from '@renderer/sync/features'
import {
  CalendarDays,
  ChevronLeft,
  CircleCheck,
  CircleHelp,
  CircleX,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  CopyPlus,
  ExternalLink,
  Forward,
  Info,
  Link,
  Mail,
  Map as MapIcon,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Plus,
  Scissors,
  Trash2,
  Video
} from 'lucide-react'
import type { Answer, CalendarEvent } from '@renderer/lib/caldav'
import { addDays, formatDate } from '@renderer/lib/calendar-time'
import { setApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { joinEventCall, openEvent, openEventChat } from '@renderer/sync/calendar'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { answerInvitation, moveEvent } from '@renderer/sync/calendar-edit'
import { deleteInBackground } from '@renderer/sync/event-jobs'
import {
  copyEvent,
  duplicateEvent,
  emailParticipants,
  eventRights,
  messageParticipants,
  openInNextcloud,
  participantEmails,
  participantUsers,
  pasteEvent,
  removalTells
} from '@renderer/sync/event-actions'
import { forwardMode } from '@renderer/sync/event-forward'
import { copyMeetingInfo, copyMeetingLink, eventMeetingInfo } from '@renderer/sync/meeting-info'
import type { PersonRef } from '@renderer/sync/actions'
import { Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { dateLocale } from '@renderer/lib/locale'
import { eventMapLink } from '@renderer/lib/places'
import { usePrefs } from '@renderer/store/prefs'

// The calendar's right-click menus: on an event, what can be done with it (answer, open, move to
// another calendar, cut, copy, duplicate, forward the invitation, reach the invited people, delete);
// on a free time, a new event or pasting the copied one there.

const ANSWERS: { answer: Answer; label: 'yes' | 'maybe' | 'no'; icon: React.ReactNode }[] = [
  { answer: 'ACCEPTED', label: 'yes', icon: <CircleCheck size={18} /> },
  { answer: 'TENTATIVE', label: 'maybe', icon: <CircleHelp size={18} /> },
  { answer: 'DECLINED', label: 'no', icon: <CircleX size={18} /> }
]

export interface EventMenuState {
  anchor: Anchor
  event: CalendarEvent
}

export function EventMenu({
  accountId,
  state,
  onClose
}: {
  accountId: string
  state: EventMenuState
  onClose: () => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const talk = useHasTalk(accountId)
  const { event, anchor } = state
  const [sub, setSub] = useState<'calendar' | 'delete' | null>(null)
  const rights = eventRights(accountId, event)
  const mapUrl = eventMapLink(usePrefs.getState().mapService, event)
  const emails = participantEmails(accountId, event)
  const hasOthers = event.attendees.some((p) => !p.isMe) || (!!event.organizer && !event.organizer.isMe)
  // Who of them has an account here, to message (looked up while the menu is open)
  const [users, setUsers] = useState<PersonRef[]>([])
  useEffect(() => {
    if (!hasOthers) return
    let current = true
    void participantUsers(accountId, event)
      .then((found) => current && setUsers(found))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, event, hasOthers])
  const act = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const back = (
    <MenuItem
      icon={<ChevronLeft size={18} />}
      label={t('common:actions.back')}
      onClick={() => setSub(null)}
    />
  )

  const confirmDelete = (onlyThis: boolean): void => {
    // Someone else's meeting is removed from the calendar; its organizer may be told you declined
    const others = rights.others
    const tells = others && removalTells(accountId, event)
    const organizerName = event.organizer?.name || event.organizer?.email || ''
    setApp({
      modal: {
        type: 'confirm',
        title: others
          ? onlyThis
            ? t('menu.removeOccurrence')
            : event.recurrenceId
              ? t('menu.removeSeries')
              : t('menu.removeEvent')
          : onlyThis
            ? t('menu.deleteOccurrence')
            : event.recurrenceId
              ? t('menu.deleteSeries')
              : t('menu.deleteEvent'),
        body: [
          onlyThis
            ? t('menu.deleteBodyOn', {
                title: event.title,
                date: formatDate(event.start, { weekday: 'long' })
              })
            : t('menu.deleteBody', { title: event.title }),
          !others && event.attendees.length ? t('menu.inviteesTold') : ''
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: others ? t('menu.removeConfirm') : t('common:actions.delete'),
        danger: true,
        // Where the organizer would be told you declined, you choose whether they are
        ...(tells ? { check: { label: t('menu.tellOrganizer', { name: organizerName }) } } : {}),
        // Gone at once, with Undo for a few seconds before it's deleted
        onConfirm: (tell) => deleteInBackground(accountId, event, onlyThis, !tells || tell !== false)
      }
    })
  }

  if (sub === 'calendar') {
    return (
      <Menu anchor={anchor} onClose={onClose}>
        {back}
        <MenuSeparator />
        <MenuTitle>{event.recurrenceId ? t('menu.moveEvery') : t('menu.moveTo')}</MenuTitle>
        {rights.moveTo.map((c) => (
          <MenuItem
            key={c.href}
            icon={<span className="menu-dot" style={{ background: c.color }} />}
            label={c.name}
            checked={c.href === event.calendarHref}
            onClick={act(() => {
              if (c.href !== event.calendarHref) void moveEvent(accountId, event, c.href)
            })}
          />
        ))}
      </Menu>
    )
  }

  if (sub === 'delete') {
    return (
      <Menu anchor={anchor} onClose={onClose}>
        {back}
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 size={18} />}
          label={t('menu.onlyOn', { date: formatDate(event.start, { weekday: 'short' }) })}
          danger
          onClick={act(() => confirmDelete(true))}
        />
        <MenuItem
          icon={<Trash2 size={18} />}
          label={t('menu.wholeSeries')}
          danger
          onClick={act(() => confirmDelete(false))}
        />
      </Menu>
    )
  }

  const live = event.start - 10 * 60_000 <= Date.now() && Date.now() < event.end
  return (
    <Menu anchor={anchor} onClose={onClose} className="event-menu">
      <MenuTitle>{event.title || t('menu.event')}</MenuTitle>
      <MenuItem
        icon={<Info size={18} />}
        label={t('menu.details')}
        onClick={act(() => openEvent(accountId, event))}
      />
      {event.talkToken && (
        <>
          <MenuItem
            icon={<Video size={18} />}
            label={live ? t('menu.joinCall') : t('menu.joinCallNotStarted')}
            onClick={act(() => joinEventCall(accountId, event))}
          />
          <MenuItem
            icon={<MessageSquare size={18} />}
            label={t('menu.openChat')}
            onClick={act(() => openEventChat(accountId, event))}
          />
        </>
      )}
      {event.onlineMeeting && !event.talkToken && (
        <MenuItem
          icon={<Video size={18} />}
          label={t('menu.joinService', { service: event.onlineMeeting.service })}
          onClick={act(() => void window.hubbub.app.openExternal(event.onlineMeeting!.url))}
        />
      )}

      {rights.answer && (
        <>
          <MenuSeparator />
          <MenuTitle>{event.recurrenceId ? t('menu.answerSeries') : t('menu.answer')}</MenuTitle>
          {ANSWERS.map((a) => (
            <MenuItem
              key={a.answer}
              icon={a.icon}
              label={t(`rsvp.${a.label}`)}
              checked={event.myAnswer === a.answer}
              onClick={act(() => void answerInvitation(accountId, event, a.answer))}
            />
          ))}
        </>
      )}

      {(rights.edit || rights.moveTo.length > 0 || rights.copy) && <MenuSeparator />}
      {rights.edit && (
        <MenuItem
          icon={<Pencil size={18} />}
          label={t('menu.edit')}
          onClick={act(() => setApp({ modal: { type: 'event-edit', accountId, eventId: event.id } }))}
        />
      )}
      {rights.moveTo.length > 0 && (
        <MenuItem
          icon={<CalendarDays size={18} />}
          label={t('menu.calendar', { name: rights.calendar?.name ?? '' })}
          hint="›"
          onClick={() => setSub('calendar')}
        />
      )}
      {rights.edit && !event.recurrenceId && (
        <MenuItem
          icon={<Scissors size={18} />}
          label={t('menu.cut')}
          onClick={act(() => copyEvent(accountId, event, true))}
        />
      )}
      {rights.copy && (
        <>
          <MenuItem
            icon={<Copy size={18} />}
            label={t('common:actions.copy')}
            onClick={act(() => copyEvent(accountId, event))}
          />
          <MenuItem
            icon={<CopyPlus size={18} />}
            label={t('menu.duplicate')}
            onClick={act(() => duplicateEvent(accountId, event))}
          />
        </>
      )}

      <MenuSeparator />
      {forwardMode(accountId, event) && (
        <MenuItem
          icon={<Forward size={18} />}
          label={t('menu.forward')}
          onClick={act(() => setApp({ modal: { type: 'event-forward', accountId, eventId: event.id } }))}
        />
      )}
      {hasOthers && (
        <>
          {emails.length > 0 && (
            <MenuItem
              icon={<Mail size={18} />}
              label={emails.length === 1 ? t('menu.emailOne') : t('menu.emailAll', { count: emails.length })}
              onClick={act(() => emailParticipants(accountId, event))}
            />
          )}
          {users.length > 0 && talk && (
            <MenuItem
              icon={<MessagesSquare size={18} />}
              label={
                users.length === 1
                  ? t('menu.messageOne', { name: users[0].name })
                  : t('menu.messageAll', { count: users.length })
              }
              onClick={act(() => void messageParticipants(accountId, users))}
            />
          )}
        </>
      )}
      {(event.talkToken || event.onlineMeeting) && (
        <MenuItem
          icon={<Link size={18} />}
          label={t('menu.copyLink')}
          onClick={act(() => copyMeetingLink(eventMeetingInfo(accountId, event)))}
        />
      )}
      <MenuItem
        icon={<ClipboardCopy size={18} />}
        label={event.talkToken || event.onlineMeeting ? t('menu.copyMeetingDetails') : t('menu.copyDetails')}
        onClick={act(() => copyMeetingInfo(eventMeetingInfo(accountId, event)))}
      />
      {mapUrl && (
        <MenuItem
          icon={<MapIcon size={18} />}
          label={t('menu.openInMap')}
          onClick={act(() => void window.hubbub.app.openExternal(mapUrl))}
        />
      )}
      {!rights.calendar?.source && (
        <MenuItem
          icon={<ExternalLink size={18} />}
          label={t('menu.openNextcloud')}
          onClick={act(() => openInNextcloud(accountId, event))}
        />
      )}

      {rights.remove && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            label={rights.others ? t('menu.remove') : t('menu.delete')}
            danger
            hint={event.recurrenceId ? '›' : undefined}
            onClick={() => (event.recurrenceId ? setSub('delete') : act(() => confirmDelete(false))())}
          />
        </>
      )}
    </Menu>
  )
}

export interface SlotMenuState {
  anchor: Anchor
  start: number
  /** A whole day (the month view, the all-day row) rather than a time */
  allDay: boolean
}

/** Right-click on a free time: a new event there, or the copied one */
export function SlotMenu({
  accountId,
  state,
  onClose
}: {
  accountId: string
  state: SlotMenuState
  onClose: () => void
}) {
  const { t } = useTranslation('calendar')
  const clip = useCalendar((s) => s.clipboard)
  const changes = mayChange(useCalendarAccess(accountId))
  const { start, allDay } = state
  const act = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const when = allDay
    ? formatDate(start, { weekday: 'short' })
    : `${formatDate(start, { weekday: 'short' })}, ${new Date(start).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`
  if (!changes) return null
  return (
    <Menu anchor={state.anchor} onClose={onClose}>
      <MenuTitle>{when}</MenuTitle>
      <MenuItem
        icon={<Plus size={18} />}
        label={allDay ? t('view.newAllDay') : t('sidebar.newEvent')}
        onClick={act(() =>
          setApp({
            modal: {
              type: 'event-edit',
              accountId,
              start,
              end: allDay ? addDays(start, 1) : start + 3_600_000,
              allDay
            }
          })
        )}
      />
      {clip && clip.accountId === accountId && (
        <MenuItem
          icon={<ClipboardPaste size={18} />}
          label={
            clip.cut
              ? t('menu.moveHere', { title: clip.event.title })
              : t('menu.pasteHere', { title: clip.event.title })
          }
          onClick={act(() => void pasteEvent(accountId, start, allDay))}
        />
      )}
    </Menu>
  )
}
