import { t } from '@renderer/i18n'
import { isOn } from '@renderer/lib/features'
import { showToast } from '@renderer/store/app'
import { usePrefs, type CalendarAccess, type PrefsState } from '@renderer/store/prefs'

// What Hubbub may do with a server's calendars (Settings → Calendar): nothing at all, only show them,
// also answer invitations, or everything. Every change to a calendar checks it here too, so a menu or
// button that forgot to doesn't change a calendar that should stay as it is. The calendar switched off in
// Settings → Features is off for every server.

const accessIn = (s: PrefsState, accountId: string): CalendarAccess =>
  isOn(s.features, 'calendar') ? (s.calendarAccess[accountId] ?? 'full') : 'off'

export const calendarAccess = (accountId: string): CalendarAccess => accessIn(usePrefs.getState(), accountId)

export const useCalendarAccess = (accountId: string): CalendarAccess =>
  usePrefs((s) => accessIn(s, accountId))

export const calendarOn = (accountId: string): boolean => calendarAccess(accountId) !== 'off'
export const mayAnswer = (access: CalendarAccess): boolean => access === 'answer' || access === 'full'
export const mayChange = (access: CalendarAccess): boolean => access === 'full'

/** Whether a change is allowed; when not, a toast says why */
export function allowed(accountId: string, kind: 'answer' | 'change'): boolean {
  const access = calendarAccess(accountId)
  if (kind === 'answer' ? mayAnswer(access) : mayChange(access)) return true
  showToast(
    access === 'off'
      ? isOn(usePrefs.getState().features, 'calendar')
        ? t('notices:calendar.offInCalendar')
        : t('notices:calendar.offInFeatures')
      : kind === 'answer'
        ? t('notices:calendar.viewOnly')
        : t('notices:calendar.changesOff'),
    'error'
  )
  return false
}
