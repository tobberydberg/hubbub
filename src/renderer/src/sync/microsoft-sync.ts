import { contactsOf } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { loadMicrosoft } from './microsoft'
import { loadMsContacts } from './ms-contacts'
import { refreshMsCalendars } from './ms-calendar'
import { useCalendar } from '@renderer/store/calendar'
import { useApp } from '@renderer/store/app'
import { mailOf } from '@renderer/store/mail'
import { loadMail } from './mail'

// Microsoft accounts kept current: the accounts read at the start, and what each shows read again when
// the accounts change (signed in, a part turned on, shown elsewhere).

export function startMicrosoft(): void {
  void loadMicrosoft()
  // Into or out of a hub: Mail shows the hub's account, or the server's own again
  let hub = useMicrosoft.getState().hub
  let hubServer: string | undefined
  useMicrosoft.subscribe((s) => {
    if (s.hub === hub) return
    const server = s.accounts.find((a) => a.id === s.hub)?.serverId ?? hubServer
    hub = s.hub
    hubServer = s.accounts.find((a) => a.id === s.hub)?.serverId
    if (server && mailOf(server)?.accounts && useApp.getState().accounts[server]?.view === 'mail')
      void loadMail(server)
  })
  let last = useMicrosoft.getState().accounts
  useMicrosoft.subscribe((s) => {
    if (s.accounts === last) return
    const servers = new Set([...last, ...s.accounts].map((a) => a.serverId))
    last = s.accounts
    for (const id of servers) {
      if (mailOf(id)?.accounts) void loadMail(id)
      // Contacts read already are read again; else when Contacts opens
      if (contactsOf(id).books) void loadMsContacts(id, true)
      if (useCalendar.getState().accounts[id]?.calendars) void refreshMsCalendars(id, true)
    }
  })
}
