import { t } from '@renderer/i18n'
import type { ServerNotification } from '@renderer/api/talk'
import { SERVER_LABEL, serverKindOf } from '@renderer/lib/notify-kinds'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { desktopNotify, kindLabel } from './desktop-notify'
import { holdBack } from './focus'
import { openNotification } from './notifications'

// Nextcloud's own notifications as desktop notifications, for the kinds turned on in Settings →
// Notifications (all off at first): Deck (a card assigned to you, due, commented on), files and folders
// shared with you, mentions in comments and in Text, and everything else Nextcloud notifies about. Talk's
// are told by the conversations and calendar reminders by the Reminders window. Clicking one opens what it
// is about, as in the bell's list, and dismisses it there.

const PREF = {
  deck: 'notifyDeck',
  shares: 'notifyShares',
  mentions: 'notifyMentions',
  nextcloud: 'notifyNextcloud'
} as const

/** A new notification from the server: shown when its kind is on; during focus time kept for the Focus chip */
export function notifyFromServer(accountId: string, n: ServerNotification): void {
  const kind = serverKindOf(n.app)
  if (!kind) return
  const prefs = usePrefs.getState()
  if (!prefs.notificationsEnabled || !prefs[PREF[kind]]) return
  const text = (n.message ?? '').split(/\r?\n/)[0].trim()
  const open = (): void => {
    void window.hubbub.app.focusWindow()
    openNotification(accountId, n)
  }
  const title = n.subject || t('notices:notify.kind.nextcloud')
  const short = text.length > 200 ? `${text.slice(0, 197)}…` : text
  const at = n.datetime ? Date.parse(n.datetime) : NaN
  const held = holdBack('nextcloud', accountId, {
    key: `${accountId}/${n.notification_id}`,
    title,
    text: short,
    at: Number.isNaN(at) ? undefined : at,
    open
  })
  if (held) return
  const multi = useApp.getState().accountOrder.length > 1
  const label = useApp.getState().accounts[accountId]?.info.label
  void desktopNotify(
    {
      title,
      kind: kindLabel(SERVER_LABEL[kind]),
      body: [short, multi ? label : ''].filter(Boolean).join(' · '),
      silent: !prefs.notifySound,
      tag: `server/${accountId}/${n.notification_id}`
    },
    open
  )
}
