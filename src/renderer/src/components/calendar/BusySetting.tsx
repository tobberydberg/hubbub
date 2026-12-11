import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { BusyBlocking } from '@shared/ipc'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { t as tr } from '@renderer/i18n'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { BUSY_DAYS } from '@renderer/sync/busy-time'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { Toggle } from '../common/Modal'

// "Block the time in Nextcloud": a calendar's busy time copied into one of the server's Nextcloud
// calendars, with the title the copies get. The same setting for a calendar from elsewhere and for a
// Microsoft calendar.

/** The setting as it's being changed */
export interface BusyDraft {
  on: boolean
  calendarHref: string
  title: string
  allDay: boolean
}

export const busyDraft = (busy: BusyBlocking | null | undefined): BusyDraft => ({
  on: !!busy,
  calendarHref: busy?.calendarHref ?? '',
  title: busy?.title ?? tr('calendar:source.busyDefault'),
  allDay: busy?.allDay ?? false
})

/** The Nextcloud calendars busy time can go into, and the one it goes into: the one chosen, else the default */
export function useBusyTarget(
  accountId: string,
  chosen: string
): { targets: CalendarInfo[]; target: CalendarInfo | undefined } {
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const preferred = usePrefs((s) => s.defaultCalendars[accountId])
  const targets = useMemo(
    () => (calendars ?? []).filter((c) => c.writable && !c.sharedBy && !c.subscription),
    [calendars]
  )
  const target =
    targets.find((c) => c.href === chosen) ?? targets.find((c) => c.href === preferred) ?? targets[0]
  return { targets, target }
}

/** The setting to save: null when it's off (or there's no calendar to copy into) */
export const busyOf = (draft: BusyDraft, target: CalendarInfo | undefined): BusyBlocking | null =>
  draft.on && target ? { calendarHref: target.href, title: draft.title, allDay: draft.allDay } : null

export function BusySetting({
  accountId,
  draft,
  onChange,
  freeHelp
}: {
  accountId: string
  draft: BusyDraft
  onChange: (draft: BusyDraft) => void
  /** What doesn't block anything, if not only the events marked as free */
  freeHelp?: string
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const changes = mayChange(useCalendarAccess(accountId))
  const { targets, target } = useBusyTarget(accountId, draft.calendarHref)
  const set = (patch: Partial<BusyDraft>): void => onChange({ ...draft, ...patch })
  return (
    <div className="src-busy">
      <div className="src-busy-head">
        <div>
          <div className="sr-title">{t('source.block')}</div>
          <div className="help">
            {t('source.blockHelp', {
              title: draft.title.trim() || t('source.busyDefault'),
              count: BUSY_DAYS
            })}
          </div>
          {draft.on && !changes && <div className="help warn">{t('source.paused')}</div>}
        </div>
        <Toggle on={draft.on} onChange={(on) => set({ on })} />
      </div>
      {draft.on && (
        <div className="src-busy-options">
          <label className="field-label">{t('io.into')}</label>
          {targets.length ? (
            <select
              className="input"
              value={target?.href ?? ''}
              onChange={(e) => set({ calendarHref: e.target.value })}
            >
              {targets.map((c) => (
                <option key={c.href} value={c.href}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="error-text">{t('source.noTarget')}</p>
          )}
          <label className="field-label">{t('source.shownAs')}</label>
          <input
            className="input"
            value={draft.title}
            maxLength={100}
            onChange={(e) => set({ title: e.target.value })}
          />
          <label className="src-busy-allday">
            <input
              type="checkbox"
              checked={draft.allDay}
              onChange={(e) => set({ allDay: e.target.checked })}
            />
            {t('source.allDay')}
          </label>
          <div className="help">{freeHelp ?? t('source.freeHelp')}</div>
        </div>
      )}
    </div>
  )
}
