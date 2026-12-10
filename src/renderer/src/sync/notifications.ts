import { t } from '@renderer/i18n'
import { talk, type NotificationAction, type ServerNotification } from '@renderer/api/talk'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { jumpToMessage, openRoom, selectAccount } from './actions'
import { showCalendar } from './calendar'
import { calendarOn } from './calendar-access'

// The notification center: everything Nextcloud notifies you about (Talk, shares, calendar reminders,
// Deck, …). Dismissing one here dismisses it on the server, so it's gone in the browser and on the
// phone too.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function remove(accountId: string, ids: number[] | 'all'): void {
  setApp((s) => {
    const a = s.accounts[accountId]
    if (!a?.notifications) return
    a.notifications = ids === 'all' ? [] : a.notifications.filter((n) => !ids.includes(n.notification_id))
  })
}

export async function dismissNotification(accountId: string, id: number): Promise<void> {
  const before = useApp.getState().accounts[accountId]?.notifications
  remove(accountId, [id])
  try {
    await talk(accountId).dismissNotification(id)
  } catch (err) {
    setApp((s) => {
      const a = s.accounts[accountId]
      if (a) a.notifications = before
    })
    showToast(t('notices:notifications.couldNotDismiss', { error: errorText(err) }), 'error')
  }
}

export async function dismissAllNotifications(accountId: string): Promise<void> {
  const before = useApp.getState().accounts[accountId]?.notifications
  remove(accountId, 'all')
  try {
    await talk(accountId).dismissAllNotifications()
  } catch (err) {
    setApp((s) => {
      const a = s.accounts[accountId]
      if (a) a.notifications = before
    })
    showToast(t('notices:notifications.couldNotDismissAll', { error: errorText(err) }), 'error')
  }
}

export async function runNotificationAction(
  accountId: string,
  n: ServerNotification,
  action: NotificationAction
): Promise<void> {
  if (action.type.toUpperCase() === 'WEB') {
    openLink(accountId, action.link)
    return
  }
  const serverUrl = useApp.getState().accounts[accountId]?.info.serverUrl ?? ''
  try {
    await talk(accountId).notificationAction(action, serverUrl)
    // An answered notification goes away on the server
    remove(accountId, [n.notification_id])
  } catch (err) {
    showToast(
      t('notices:notifications.actionFailed', { action: action.label, error: errorText(err) }),
      'error'
    )
  }
}

/**
 * Nextcloud's reminder of an event: from its calendar app ("dav"), about the event by its UID's hash
 * (Nextcloud has no object type "calendar_reminder"; that is the notification's subject)
 */
export const isEventReminder = (n: Pick<ServerNotification, 'app'>): boolean => n.app === 'dav'

/**
 * Opens what a notification is about (Talk conversations and messages in Hubbub, the rest in the
 * browser) and dismisses it: once opened, it has been seen, everywhere
 */
export function openNotification(accountId: string, n: ServerNotification): void {
  if (isEventReminder(n) && calendarOn(accountId)) {
    selectAccount(accountId)
    showCalendar(accountId, true)
  } else if (n.link) {
    openLink(accountId, n.link)
  } else {
    return
  }
  void dismissNotification(accountId, n.notification_id)
}

/** A Talk link of this server ({server}/call/{token}#message_{id}) as conversation and message */
export function talkLinkTarget(
  link: string,
  serverUrl: string
): { token: string; messageId?: number } | null {
  let url: URL
  let base: URL
  try {
    url = new URL(link)
    base = new URL(serverUrl.replace(/\/*$/, '/'))
  } catch {
    return null
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null
  const rest = url.pathname.slice(base.pathname.length)
  const token = /^(?:index\.php\/)?call\/([a-z0-9]{4,30})\/?$/i.exec(rest)?.[1]
  if (!token) return null
  const id = /^#message_(\d+)$/.exec(url.hash)?.[1]
  return { token, messageId: id ? Number(id) : undefined }
}

/** A link to a file or folder in Nextcloud Files on this server ({server}/f/{id}, {server}/apps/files/…) */
export function isFileLink(link: string, serverUrl: string): boolean {
  let url: URL
  let base: URL
  try {
    url = new URL(link)
    base = new URL(serverUrl.replace(/\/*$/, '/'))
  } catch {
    return false
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return false
  return /^(?:index\.php\/)?(?:f\/\d+|apps\/files(?:\/|$))/.test(url.pathname.slice(base.pathname.length))
}

/**
 * Opens a link from Nextcloud: Talk conversations and messages in Hubbub, files in a Nextcloud window
 * of Hubbub's, the rest in the browser
 */
export function openLink(accountId: string, link: string): void {
  const a = useApp.getState().accounts[accountId]
  const target = a ? talkLinkTarget(link, a.info.serverUrl) : null
  if (target && a?.rooms[target.token]) {
    selectAccount(accountId)
    if (target.messageId) void jumpToMessage(accountId, target.token, target.messageId)
    else openRoom(accountId, target.token)
    return
  }
  if (a && isFileLink(link, a.info.serverUrl)) void window.hubbub.app.openNextcloud(accountId, link)
  else void window.hubbub.app.openExternal(link)
}
