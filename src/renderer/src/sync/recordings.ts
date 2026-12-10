import { t } from '@renderer/i18n'
import type { NotificationAction, ServerNotification } from '@renderer/api/talk'
import { showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, selectAccount } from './actions'
import { desktopNotify, kindLabel } from './desktop-notify'
import { runNotificationAction } from './notifications'

// Call recordings: when the recording server has uploaded one (or its transcript or summary), Talk
// notifies whoever started it, with "Share to chat" and "Dismiss". Hubbub shows that as a desktop
// notification and as a bar in the conversation, and can share it in the chat by itself.

/** Talk's notifications about a call's recording, transcript or summary; object_id is the conversation */
export function isRecordingNotice(n: ServerNotification): boolean {
  return n.app === 'spreed' && (n.object_type === 'recording' || n.object_type === 'recording_information')
}

export function shareAction(n: ServerNotification): NotificationAction | undefined {
  return n.actions?.find((a) => a.type.toUpperCase() === 'POST' && /\/share-chat(\?|$)/.test(a.link))
}

export function dismissAction(n: ServerNotification): NotificationAction | undefined {
  return n.actions?.find((a) => a.type.toUpperCase() === 'DELETE')
}

/** The recording notices for one conversation, oldest first */
export function recordingNotices(
  notifications: ServerNotification[] | undefined,
  token: string
): ServerNotification[] {
  return (notifications ?? [])
    .filter((n) => isRecordingNotice(n) && n.object_id === token)
    .sort((a, b) => a.notification_id - b.notification_id)
}

/** A new recording notice: shared in the chat right away when that's the setting, else shown */
export async function onRecordingNotice(accountId: string, n: ServerNotification): Promise<void> {
  const room = useApp.getState().accounts[accountId]?.rooms[n.object_id]
  const share = shareAction(n)
  if (share && usePrefs.getState().shareRecordings) {
    await runNotificationAction(accountId, n, share)
    showToast(
      room
        ? t('notices:recordings.sharedIn', {
            name: n.subject || t('notices:recordings.theRecording'),
            room: room.displayName
          })
        : t('notices:recordings.sharedInChat', { name: n.subject || t('notices:recordings.theRecording') })
    )
    return
  }
  if (!usePrefs.getState().notificationsEnabled || !usePrefs.getState().notifyRecordings) return
  void desktopNotify(
    {
      title: n.subject || t('notices:recordings.callRecording'),
      kind: kindLabel('recording'),
      body: [room?.displayName, share ? t('notices:recordings.clickToShare') : n.message?.split('\n')[0]]
        .filter(Boolean)
        .join(' · '),
      silent: !usePrefs.getState().notifySound,
      tag: `recording/${n.notification_id}`
    },
    () => {
      void window.hubbub.app.focusWindow()
      selectAccount(accountId)
      if (room) openRoom(accountId, room.token)
    }
  )
}
