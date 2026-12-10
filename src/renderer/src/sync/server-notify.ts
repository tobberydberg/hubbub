import { t } from '@renderer/i18n'
import type { ServerNotification } from '@renderer/api/talk'
import { SERVER_LABEL, serverKindOf } from '@renderer/lib/notify-kinds'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { desktopNotify, kindLabel } from './desktop-notify'
import { useFocus } from './focus'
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

/** A new notification from the server: shown when its kind is on (not during focus time) */
export function notifyFromServer(accountId: string, n: ServerNotification): void {
  const kind = serverKindOf(n.app)
  if (!kind) return
  const prefs = usePrefs.getState()
  if (!prefs.notificationsEnabled || !prefs[PREF[kind]] || useFocus.getState().reason) return
  const multi = useApp.getState().accountOrder.length > 1
  const label = useApp.getState().accounts[accountId]?.info.label
  const text = (n.message ?? '').split(/\r?\n/)[0].trim()
  void desktopNotify(
    {
      title: n.subject || t('notices:notify.kind.nextcloud'),
      kind: kindLabel(SERVER_LABEL[kind]),
      body: [text.length > 200 ? `${text.slice(0, 197)}…` : text, multi ? label : '']
        .filter(Boolean)
        .join(' · '),
      silent: !prefs.notifySound,
      tag: `server/${accountId}/${n.notification_id}`
    },
    () => {
      void window.hubbub.app.focusWindow()
      openNotification(accountId, n)
    }
  )
}
