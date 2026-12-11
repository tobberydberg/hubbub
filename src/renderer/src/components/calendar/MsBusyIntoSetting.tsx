import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MsBusyInto } from '@shared/microsoft'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { isBirthdayCalendar } from '@renderer/lib/ms-busy-into'
import { t as tr } from '@renderer/i18n'
import { useCalendar } from '@renderer/store/calendar'
import { BUSY_DAYS } from '@renderer/sync/busy-time'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { Toggle } from '../common/Modal'

// "Block the time in Microsoft 365", in a Microsoft calendar's settings: busy time from the server's own
// calendars and calendars from elsewhere, copied into this calendar (sync/ms-busy-into.ts).

export interface BusyIntoDraft {
  on: boolean
  from: string[]
  title: string
  allDay: boolean
}

export const busyIntoDraft = (saved: MsBusyInto | undefined): BusyIntoDraft => ({
  on: !!saved,
  from: saved?.from ?? [],
  title: saved?.title ?? tr('calendar:source.busyDefault'),
  allDay: saved?.allDay ?? false
})

/** The setting to save: null when it's off, or no calendar is chosen */
export const busyIntoOf = (draft: BusyIntoDraft): MsBusyInto | null =>
  draft.on && draft.from.length ? { from: draft.from, title: draft.title, allDay: draft.allDay } : null

const NONE: CalendarInfo[] = []

export function MsBusyIntoSetting({
  accountId,
  calendar,
  draft,
  onChange
}: {
  accountId: string
  /** The Microsoft calendar the copies go into */
  calendar: CalendarInfo
  draft: BusyIntoDraft
  onChange: (draft: BusyIntoDraft) => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const changes = mayChange(useCalendarAccess(accountId))
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars) ?? NONE
  const external = useCalendar((s) => s.accounts[accountId]?.external) ?? NONE
  // Your own calendars, not others' shared with you, subscriptions or your contacts' birthdays: their
  // events aren't your busy time
  const sources = useMemo(
    () => [
      ...calendars.filter((c) => !c.sharedBy && !c.subscription && !isBirthdayCalendar(c.href)),
      ...external
    ],
    [calendars, external]
  )
  const set = (patch: Partial<BusyIntoDraft>): void => onChange({ ...draft, ...patch })
  const pick = (href: string, on: boolean): void =>
    set({ from: on ? [...draft.from, href] : draft.from.filter((h) => h !== href) })
  return (
    <div className="src-busy ms-busy-into">
      <div className="src-busy-head">
        <div>
          <div className="sr-title">{t('source.blockMs')}</div>
          <div className="help">
            {t('source.blockMsHelp', {
              title: draft.title.trim() || t('source.busyDefault'),
              count: BUSY_DAYS
            })}
          </div>
          {draft.on && !calendar.writable && <div className="help warn">{t('source.msNotWritable')}</div>}
          {draft.on && calendar.writable && !changes && <div className="help warn">{t('source.paused')}</div>}
        </div>
        <Toggle on={draft.on} onChange={(on) => set({ on })} />
      </div>
      {draft.on && (
        <div className="src-busy-options">
          <label className="field-label">{t('source.copyFrom')}</label>
          {sources.length ? (
            sources.map((c) => (
              <label key={c.href} className="src-busy-allday">
                <input
                  type="checkbox"
                  checked={draft.from.includes(c.href)}
                  onChange={(e) => pick(c.href, e.target.checked)}
                />
                {c.source && c.source.name !== c.name ? `${c.name} · ${c.source.name}` : c.name}
              </label>
            ))
          ) : (
            <p className="error-text">{t('source.noSources')}</p>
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
          <div className="help">{t('source.freeHelp')}</div>
        </div>
      )}
    </div>
  )
}
