import { create } from 'zustand'
import { talk } from '@renderer/api/talk'
import { activityChanged } from './activity'
import { refreshCalendars } from './calendar'
import { getSync } from './engine'
import { loadTasks } from './tasks'

// Live updates from the server's push server (notify_push), when it has one: a new notification is
// fetched at once, and activity (a calendar or task changed, something shared) brings the calendars
// and tasks up to date right away. While it is connected, notifications are checked only now and then
// to be safe (see pace.ts); when it goes away, as often as without one, straight away.

export const usePush = create<{ connected: Record<string, boolean> }>(() => ({ connected: {} }))

let listening = false

function listen(): void {
  if (listening) return
  listening = true
  window.hubbub.push.onEvent((accountId, type) => {
    if (type === 'connected' || type === 'disconnected') {
      usePush.setState((s) => ({ connected: { ...s.connected, [accountId]: type === 'connected' } }))
      getSync(accountId)?.pushChanged(type === 'connected')
    } else if (type === 'notification') {
      getSync(accountId)?.checkNotificationsNow()
    } else if (type === 'activity') {
      activityChanged(accountId)
      void refreshCalendars(accountId)
      void loadTasks(accountId)
    }
  })
}

/** Connects to the server's push server, if it has one */
export async function startLivePush(accountId: string): Promise<void> {
  listen()
  const url = await talk(accountId)
    .pushEndpoint()
    .catch(() => null)
  if (url) await window.hubbub.push.start(accountId, url).catch(() => false)
}
