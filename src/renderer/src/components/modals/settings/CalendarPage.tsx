import { useEffect } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { isOn } from '@renderer/lib/features'
import { MAP_SERVICES, type MapService } from '@renderer/lib/places'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs, type CalendarAccess } from '@renderer/store/prefs'
import { refreshCalendars, setCalendarAccess } from '@renderer/sync/calendar'
import { calendarAccess, mayChange } from '@renderer/sync/calendar-access'
import { Toggle } from '../../common/Modal'
import { GoTo, More, Row, Section } from './ui'
import { DeckCalendarSetting } from './DeckCalendarSetting'
import { MyAddresses, OtherCalendars } from './CalendarSources'

// Settings → Calendar: what Hubbub may do with each server's calendars and where new events go, calendars
// from elsewhere, how the calendar looks, tasks and Deck's boards in it, meetings, and the addresses that
// are yours. Invitations that come by mail are in Mail, as they're read from the mail account there.

/** The choices, in order; their names and what they mean are calendar.access.<value>.label and .sub */
const ACCESS: CalendarAccess[] = ['full', 'answer', 'view', 'off']

export function CalendarPage() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  const tasksOn = isOn(prefs.features, 'tasks')
  const deck = useApp((s) =>
    s.accountOrder.some((id) => s.accounts[id]?.caps?.deck?.apiVersions?.includes('1.0'))
  )
  return (
    <>
      <Section page="calendar" id="access">
        <CalendarUse />
        <DefaultCalendars />
        <Row title={t('calendar.deletedEvents.title')} sub={t('calendar.deletedEvents.sub')}>
          <select
            className="setting-select"
            value={prefs.deletedEvents}
            onChange={(e) => prefs.set({ deletedEvents: e.target.value as 'trash' | 'forGood' })}
          >
            <option value="trash">{t('calendar.deletedEvents.trash')}</option>
            <option value="forGood">{t('calendar.deletedEvents.forGood')}</option>
          </select>
        </Row>
        <p className="help settings-see">
          <Trans
            t={t}
            i18nKey="settingsTidy.calendarSee"
            components={{
              mail: (
                <GoTo page="mail" section="invitations">
                  {null}
                </GoTo>
              )
            }}
          />
        </p>
      </Section>
      <Section page="calendar" id="other-calendars" intro={t('accounts.otherCalendars.intro')}>
        <OtherCalendars />
      </Section>
      <Section page="calendar" id="view">
        <Row title={t('calendar.weekNumbers.title')} sub={t('calendar.weekNumbers.sub')}>
          <Toggle on={prefs.calendarWeekNumbers} onChange={(v) => prefs.set({ calendarWeekNumbers: v })} />
        </Row>
        <Row title={t('calendar.weekends.title')} sub={t('calendar.weekends.sub')}>
          <Toggle on={prefs.calendarWeekends} onChange={(v) => prefs.set({ calendarWeekends: v })} />
        </Row>
        <More>
          <Row title={t('calendar.invitationBadge.title')} sub={t('calendar.invitationBadge.sub')}>
            <Toggle on={prefs.invitationBadge} onChange={(v) => prefs.set({ invitationBadge: v })} />
          </Row>
        </More>
      </Section>
      {(tasksOn || deck) && (
        <Section page="calendar" id="tasks">
          {tasksOn && (
            <Row title={t('calendar.tasks.title')} sub={t('calendar.tasks.sub')}>
              <Toggle on={prefs.calendarTasks} onChange={(v) => prefs.set({ calendarTasks: v })} />
            </Row>
          )}
          <DeckCalendarSetting />
        </Section>
      )}
      <Section page="calendar" id="meetings">
        <Row title={t('calendar.eventTalk.title')} sub={t('calendar.eventTalk.sub')}>
          <Toggle on={prefs.eventTalk} onChange={(v) => prefs.set({ eventTalk: v })} />
        </Row>
        <Row title={t('calendar.meetingStrip.title')} sub={t('calendar.meetingStrip.sub')}>
          <Toggle on={prefs.meetingStrip} onChange={(v) => prefs.set({ meetingStrip: v })} />
        </Row>
        <Row title={t('calendar.sharedAlerts.title')} sub={t('calendar.sharedAlerts.sub')}>
          <Toggle on={prefs.sharedCalendarAlerts} onChange={(v) => prefs.set({ sharedCalendarAlerts: v })} />
        </Row>
        <Row title={t('calendar.meetingNotesAuto.title')} sub={t('calendar.meetingNotesAuto.sub')}>
          <Toggle on={prefs.meetingNotesAuto} onChange={(v) => prefs.set({ meetingNotesAuto: v })} />
        </Row>
        <Row title={t('calendar.meetingNotesEditable.title')} sub={t('calendar.meetingNotesEditable.sub')}>
          <Toggle on={prefs.meetingNotesEditable} onChange={(v) => prefs.set({ meetingNotesEditable: v })} />
        </Row>
      </Section>
      <Section page="calendar" id="places">
        <Row title={t('calendar.placeLookup.title')} sub={t('calendar.placeLookup.sub')}>
          <Toggle on={prefs.placeLookup} onChange={(v) => prefs.set({ placeLookup: v })} />
        </Row>
        <Row title={t('calendar.mapService.title')} sub={t('calendar.mapService.sub')}>
          <select
            className="setting-select"
            value={prefs.mapService}
            onChange={(e) => prefs.set({ mapService: e.target.value as MapService })}
          >
            {MAP_SERVICES.map((m) => (
              <option key={m} value={m}>
                {t(`calendar.mapService.${m}`)}
              </option>
            ))}
          </select>
        </Row>
      </Section>
      <Section page="calendar" id="addresses" intro={t('accounts.addresses.intro')}>
        <MyAddresses />
      </Section>
    </>
  )
}

/** What Hubbub does with each server's calendars, from hiding them to everything */
function CalendarUse() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const chosen = usePrefs((s) => s.calendarAccess)
  return (
    <>
      {order.map((id) => {
        const value = chosen[id] ?? 'full'
        const label =
          order.length > 1
            ? t('calendar.access.titleOn', { server: accounts[id]?.info.label ?? id })
            : t('calendar.access.title')
        return (
          <Row key={id} title={label} sub={t(`calendar.access.${value}.sub`)}>
            <select
              className="setting-select"
              value={value}
              onChange={(e) => setCalendarAccess(id, e.target.value as CalendarAccess)}
            >
              {ACCESS.map((a) => (
                <option key={a} value={a}>
                  {t(`calendar.access.${a}.label`)}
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
  const { t } = useTranslation(['settings', 'common'])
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
            title={t('calendar.defaultCalendar')}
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
              {!writable.length && <option value="">{t('common:status.loading')}</option>}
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
