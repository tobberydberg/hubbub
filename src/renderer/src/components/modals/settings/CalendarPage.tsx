import { useEffect } from 'react'
import { isOn } from '@renderer/lib/features'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs, type CalendarAccess } from '@renderer/store/prefs'
import { refreshCalendars, setCalendarAccess } from '@renderer/sync/calendar'
import { calendarAccess, mayChange } from '@renderer/sync/calendar-access'
import { Toggle } from '../../common/Modal'
import { GoTo, More, Row, Section } from './ui'

// Settings → Calendar: what Hubbub may do with each server's calendars and where new events go, how the
// calendar looks, and meetings. Calendars from elsewhere and your addresses are in Accounts; invitations
// that come by mail in Mail.

const ACCESS: { value: CalendarAccess; label: string; sub: string }[] = [
  {
    value: 'full',
    label: 'View and change',
    sub: 'Create, change, move and delete events, and answer invitations'
  },
  {
    value: 'answer',
    label: 'View and answer invitations',
    sub: 'Yes, Maybe and No to invitations; events aren’t created, changed or deleted'
  },
  {
    value: 'view',
    label: 'View only',
    sub: 'Hubbub doesn’t change anything in your calendars (and adds no invitations from mail or busy time)'
  },
  {
    value: 'off',
    label: 'Off',
    sub: 'No calendar in Hubbub: no calendar view, meetings in Today, next-meeting strip or invitations'
  }
]

export function CalendarPage() {
  const prefs = usePrefs()
  const tasksOn = isOn(prefs.features, 'tasks')
  return (
    <>
      <Section page="calendar" id="access">
        <CalendarUse />
        <DefaultCalendars />
        <p className="help settings-see">
          Calendars from Google, iCloud and others are added in{' '}
          <GoTo page="accounts" section="other-calendars">
            Accounts
          </GoTo>
          ; invitations that come by mail in{' '}
          <GoTo page="mail" section="invitations">
            Mail
          </GoTo>
          .
        </p>
      </Section>
      <Section page="calendar" id="view">
        <Row title="Show week numbers" sub="In the small month, and in the week and month views">
          <Toggle on={prefs.calendarWeekNumbers} onChange={(v) => prefs.set({ calendarWeekNumbers: v })} />
        </Row>
        <Row title="Show weekends in the week view" sub="Monday to Sunday instead of Monday to Friday">
          <Toggle on={prefs.calendarWeekends} onChange={(v) => prefs.set({ calendarWeekends: v })} />
        </Row>
        {tasksOn && (
          <Row title="Show tasks with a due date" sub="On their day, or at their time; they open in Tasks">
            <Toggle on={prefs.calendarTasks} onChange={(v) => prefs.set({ calendarTasks: v })} />
          </Row>
        )}
        <More>
          <Row title="Count unanswered invitations" sub="On the calendar switch under the server">
            <Toggle on={prefs.invitationBadge} onChange={(v) => prefs.set({ invitationBadge: v })} />
          </Row>
        </More>
      </Section>
      <Section page="calendar" id="meetings">
        <Row
          title="Next meeting in the chat sidebar"
          sub="From 10 minutes before a meeting with a call until it ends, with Join"
        >
          <Toggle on={prefs.meetingStrip} onChange={(v) => prefs.set({ meetingStrip: v })} />
        </Row>
        <Row
          title="Create meeting notes automatically"
          sub="Opening a meeting’s hub makes its notes in Notes (category Meetings, from the template “Meeting notes”) when it has none yet. Off: the hub has a button for them."
        >
          <Toggle on={prefs.meetingNotesAuto} onChange={(v) => prefs.set({ meetingNotesAuto: v })} />
        </Row>
        <Row
          title="Let everyone invited edit the notes"
          sub="New notes of meetings you organize are shared with each person invited who is on your server, to edit in Hubbub or Nextcloud. People invited by mail get a view-only link when you share the notes. Each meeting’s hub can turn it off."
        >
          <Toggle on={prefs.meetingNotesEditable} onChange={(v) => prefs.set({ meetingNotesEditable: v })} />
        </Row>
      </Section>
    </>
  )
}

/** What Hubbub does with each server's calendars, from hiding them to everything */
function CalendarUse() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const chosen = usePrefs((s) => s.calendarAccess)
  return (
    <>
      {order.map((id) => {
        const value = chosen[id] ?? 'full'
        const label = order.length > 1 ? `Calendar on ${accounts[id]?.info.label ?? id}` : 'Calendar'
        return (
          <Row key={id} title={label} sub={ACCESS.find((a) => a.value === value)?.sub}>
            <select
              className="setting-select"
              value={value}
              onChange={(e) => setCalendarAccess(id, e.target.value as CalendarAccess)}
            >
              {ACCESS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </Row>
        )
      })}
    </>
  )
}

/** Per server: the calendar new events go into */
function DefaultCalendars() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const calendars = useCalendar((s) => s.accounts)
  const chosen = usePrefs((s) => s.defaultCalendars)
  // Only where Hubbub creates events
  usePrefs((s) => s.calendarAccess)
  const shown = order.filter((id) => mayChange(calendarAccess(id)))
  useEffect(() => {
    for (const id of order) if (!useCalendar.getState().accounts[id]?.calendars) void refreshCalendars(id)
  }, [order])
  return (
    <>
      {shown.map((id) => {
        const writable = (calendars[id]?.calendars ?? []).filter((c) => c.writable)
        const current = writable.find((c) => c.href === chosen[id]) ?? writable.find((c) => !c.sharedBy)
        return (
          <Row
            key={id}
            title="Default calendar for new events"
            sub={shown.length > 1 ? accounts[id]?.info.label : undefined}
          >
            <select
              className="setting-select"
              value={current?.href ?? ''}
              disabled={!writable.length}
              onChange={(e) => {
                usePrefs.getState().set({ defaultCalendars: { ...chosen, [id]: e.target.value } })
              }}
            >
              {!writable.length && <option value="">Loading…</option>}
              {writable.map((c) => (
                <option key={c.href} value={c.href}>
                  {c.name}
                  {c.sharedBy ? ` (${c.sharedBy})` : ''}
                </option>
              ))}
            </select>
          </Row>
        )
      })}
    </>
  )
}
