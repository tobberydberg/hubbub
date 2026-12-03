import { contactsOf } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { loadMicrosoft } from './microsoft'
import { loadMsContacts } from './ms-contacts'
import { refreshMsCalendars } from './ms-calendar'
import { useCalendar } from '@renderer/store/calendar'

// Microsoft accounts kept current: the accounts read at the start, and what each shows read again when
// the accounts change (signed in, a part turned on, shown elsewhere).

export function startMicrosoft(): void {
  void loadMicrosoft()
  let last = useMicrosoft.getState().accounts
  useMicrosoft.subscribe((s) => {
    if (s.accounts === last) return
    const servers = new Set([...last, ...s.accounts].map((a) => a.serverId))
    last = s.accounts
    for (const id of servers) {
      // Contacts read already are read again; else when Contacts opens
      if (contactsOf(id).books) void loadMsContacts(id, true)
      if (useCalendar.getState().accounts[id]?.calendars) void refreshMsCalendars(id, true)
    }
  })
}
