import { showToast } from '@renderer/store/app'
import { usePrefs, type CalendarAccess } from '@renderer/store/prefs'

// What Hubbub may do with a server's calendars (Settings → Calendar): nothing at all, only show them,
// also answer invitations, or everything. Every change to a calendar checks it here too, so a menu or
// button that forgot to doesn't change a calendar that should stay as it is.

export const calendarAccess = (accountId: string): CalendarAccess =>
  usePrefs.getState().calendarAccess[accountId] ?? 'full'

export const useCalendarAccess = (accountId: string): CalendarAccess =>
  usePrefs((s) => s.calendarAccess[accountId] ?? 'full')

export const calendarOn = (accountId: string): boolean => calendarAccess(accountId) !== 'off'
export const mayAnswer = (access: CalendarAccess): boolean => access === 'answer' || access === 'full'
export const mayChange = (access: CalendarAccess): boolean => access === 'full'

/** Whether a change is allowed; when not, a toast says why */
export function allowed(accountId: string, kind: 'answer' | 'change'): boolean {
  const access = calendarAccess(accountId)
  if (kind === 'answer' ? mayAnswer(access) : mayChange(access)) return true
  showToast(
    access === 'off'
      ? 'The calendar is turned off in Settings → Calendar'
      : kind === 'answer'
        ? 'The calendar is view-only in Settings → Calendar'
        : 'Changing events is turned off in Settings → Calendar',
    'error'
  )
  return false
}
