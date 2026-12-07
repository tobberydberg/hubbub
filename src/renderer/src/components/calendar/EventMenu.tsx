import { useEffect, useState } from 'react'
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
import { answerInvitation, deleteEvent, moveEvent } from '@renderer/sync/calendar-edit'
import {
  copyEvent,
  duplicateEvent,
  emailParticipants,
  eventRights,
  messageParticipants,
  openInNextcloud,
  participantEmails,
  participantUsers,
  pasteEvent
} from '@renderer/sync/event-actions'
import { forwardMode } from '@renderer/sync/event-forward'
import { copyMeetingInfo, copyMeetingLink, eventMeetingInfo } from '@renderer/sync/meeting-info'
import type { PersonRef } from '@renderer/sync/actions'
import { Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { dateLocale } from '@renderer/lib/locale'

// The calendar's right-click menus: on an event, what can be done with it (answer, open, move to
// another calendar, cut, copy, duplicate, forward the invitation, reach the invited people, delete);
// on a free time, a new event or pasting the copied one there.

const ANSWERS: { answer: Answer; label: string; icon: React.ReactNode }[] = [
  { answer: 'ACCEPTED', label: 'Yes', icon: <CircleCheck size={18} /> },
  { answer: 'TENTATIVE', label: 'Maybe', icon: <CircleHelp size={18} /> },
  { answer: 'DECLINED', label: 'No', icon: <CircleX size={18} /> }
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
  const { event, anchor } = state
  const [sub, setSub] = useState<'calendar' | 'delete' | null>(null)
  const rights = eventRights(accountId, event)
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
  const back = <MenuItem icon={<ChevronLeft size={18} />} label="Back" onClick={() => setSub(null)} />

  const confirmDelete = (onlyThis: boolean): void => {
    setApp({
      modal: {
        type: 'confirm',
        title: onlyThis
          ? 'Delete this occurrence?'
          : event.recurrenceId
            ? 'Delete the whole series?'
            : 'Delete the event?',
        body: [
          `“${event.title}”${onlyThis ? ` on ${formatDate(event.start, { weekday: 'long' })}` : ''}.`,
          event.attendees.length ? 'The invited people are told.' : ''
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: () => {
          void deleteEvent(accountId, event, onlyThis).then((ok) => {
            if (ok)
              setApp((s) => void (s.rhs?.type === 'event' && s.rhs.eventId === event.id && (s.rhs = null)))
          })
        }
      }
    })
  }

  if (sub === 'calendar') {
    return (
      <Menu anchor={anchor} onClose={onClose}>
        {back}
        <MenuSeparator />
        <MenuTitle>{event.recurrenceId ? 'Move every occurrence to' : 'Move to'}</MenuTitle>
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
          label={`Only ${formatDate(event.start, { weekday: 'short' })}`}
          danger
          onClick={act(() => confirmDelete(true))}
        />
        <MenuItem
          icon={<Trash2 size={18} />}
          label="The whole series"
          danger
          onClick={act(() => confirmDelete(false))}
        />
      </Menu>
    )
  }

  const live = event.start - 10 * 60_000 <= Date.now() && Date.now() < event.end
  return (
    <Menu anchor={anchor} onClose={onClose} className="event-menu">
      <MenuTitle>{event.title || 'Event'}</MenuTitle>
      <MenuItem
        icon={<Info size={18} />}
        label="Show details"
        onClick={act(() => openEvent(accountId, event))}
      />
      {event.talkToken && (
        <>
          <MenuItem
            icon={<Video size={18} />}
            label={live ? 'Join call' : 'Join call (not started)'}
            onClick={act(() => joinEventCall(accountId, event))}
          />
          <MenuItem
            icon={<MessageSquare size={18} />}
            label="Open the meeting’s chat"
            onClick={act(() => openEventChat(accountId, event))}
          />
        </>
      )}
      {event.onlineMeeting && !event.talkToken && (
        <MenuItem
          icon={<Video size={18} />}
          label={`Join ${event.onlineMeeting.service} meeting`}
          onClick={act(() => void window.hubbub.app.openExternal(event.onlineMeeting!.url))}
        />
      )}

      {rights.answer && (
        <>
          <MenuSeparator />
          <MenuTitle>{event.recurrenceId ? 'Your answer (every occurrence)' : 'Your answer'}</MenuTitle>
          {ANSWERS.map((a) => (
            <MenuItem
              key={a.answer}
              icon={a.icon}
              label={a.label}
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
          label="Edit…"
          onClick={act(() => setApp({ modal: { type: 'event-edit', accountId, eventId: event.id } }))}
        />
      )}
      {rights.moveTo.length > 0 && (
        <MenuItem
          icon={<CalendarDays size={18} />}
          label={`Calendar: ${rights.calendar?.name ?? ''}`}
          hint="›"
          onClick={() => setSub('calendar')}
        />
      )}
      {rights.edit && !event.recurrenceId && (
        <MenuItem
          icon={<Scissors size={18} />}
          label="Cut"
          onClick={act(() => copyEvent(accountId, event, true))}
        />
      )}
      {rights.copy && (
        <>
          <MenuItem icon={<Copy size={18} />} label="Copy" onClick={act(() => copyEvent(accountId, event))} />
          <MenuItem
            icon={<CopyPlus size={18} />}
            label="Duplicate…"
            onClick={act(() => duplicateEvent(accountId, event))}
          />
        </>
      )}

      <MenuSeparator />
      {forwardMode(accountId, event) && (
        <MenuItem
          icon={<Forward size={18} />}
          label="Forward invite…"
          onClick={act(() => setApp({ modal: { type: 'event-forward', accountId, eventId: event.id } }))}
        />
      )}
      {hasOthers && (
        <>
          {emails.length > 0 && (
            <MenuItem
              icon={<Mail size={18} />}
              label={
                emails.length === 1 ? 'Email the other person' : `Email everyone invited (${emails.length})`
              }
              onClick={act(() => emailParticipants(accountId, event))}
            />
          )}
          {users.length > 0 && (
            <MenuItem
              icon={<MessagesSquare size={18} />}
              label={
                users.length === 1 ? `Message ${users[0].name}` : `Message everyone invited (${users.length})`
              }
              onClick={act(() => void messageParticipants(accountId, users))}
            />
          )}
        </>
      )}
      {(event.talkToken || event.onlineMeeting) && (
        <MenuItem
          icon={<Link size={18} />}
          label="Copy meeting link"
          onClick={act(() => copyMeetingLink(eventMeetingInfo(accountId, event)))}
        />
      )}
      <MenuItem
        icon={<ClipboardCopy size={18} />}
        label={event.talkToken || event.onlineMeeting ? 'Copy meeting details' : 'Copy details'}
        onClick={act(() => copyMeetingInfo(eventMeetingInfo(accountId, event)))}
      />
      {!rights.calendar?.source && (
        <MenuItem
          icon={<ExternalLink size={18} />}
          label="Open in Nextcloud Calendar"
          onClick={act(() => openInNextcloud(accountId, event))}
        />
      )}

      {rights.edit && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            label="Delete…"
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
        label={allDay ? 'New all-day event' : 'New event'}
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
          label={`${clip.cut ? 'Move' : 'Paste'} “${clip.event.title}” here`}
          onClick={act(() => void pasteEvent(accountId, start, allDay))}
        />
      )}
    </Menu>
  )
}
