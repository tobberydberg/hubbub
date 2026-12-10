import { t } from '@renderer/i18n'
import { create } from 'zustand'
import type { NotifyOptions, NotifyResult } from '@shared/ipc'
import type { KindLabel } from '@renderer/lib/notify-kinds'
import { showToast } from '@renderer/store/app'
import { announce } from '@renderer/components/common/a11y'

// Desktop notifications go through the main process, which hears it when the system refuses one. Then
// Hubbub says so once (and Settings → Notifications shows why) instead of staying silent.

const handlers = new Map<string, () => void>()
const actionHandlers = new Map<string, (index: number) => void>()
const KEEP_HANDLERS = 200

/** Why the system refused the last notification; null once one was shown again */
export const useNotifyBlocked = create<{ reason: string | null }>(() => ({ reason: null }))

const LABELS: Record<KindLabel, () => string> = {
  event: () => t('notices:notify.kind.event'),
  message: () => t('notices:notify.kind.message'),
  mention: () => t('notices:notify.kind.mention'),
  call: () => t('notices:notify.kind.call'),
  mail: () => t('notices:notify.kind.mail'),
  invitation: () => t('notices:notify.kind.invitation'),
  reminder: () => t('notices:notify.kind.reminder'),
  recording: () => t('notices:notify.kind.recording'),
  deck: () => t('notices:notify.kind.deck'),
  share: () => t('notices:notify.kind.share'),
  nextcloud: () => t('notices:notify.kind.nextcloud'),
  focus: () => t('notices:notify.kind.focus'),
  account: () => t('notices:notify.kind.account')
}

/** What a notification is, as it says it ("Event reminder", "New mail", …; see NotifyOptions.kind) */
export const kindLabel = (kind: KindLabel): string => LABELS[kind]()

let listening = false
let told = false

function listen(): void {
  if (listening) return
  listening = true
  window.hubbub.notify.onClick((id) => {
    handlers.get(id)?.()
    handlers.delete(id)
    actionHandlers.delete(id)
  })
  window.hubbub.notify.onAction((id, index) => {
    actionHandlers.get(id)?.(index)
    handlers.delete(id)
    actionHandlers.delete(id)
  })
}

export async function desktopNotify(
  opts: NotifyOptions,
  onClick?: () => void,
  /** One of opts.actions was chosen, by its index */
  onAction?: (index: number) => void
): Promise<NotifyResult> {
  listen()
  // Said aloud too, for screen readers (also when the system shows no notification)
  const title = opts.kind ? `${opts.kind} · ${opts.title}` : opts.title
  announce(opts.body ? `${title}: ${opts.body}` : title)
  const id = crypto.randomUUID()
  if (onClick) {
    handlers.set(id, onClick)
    // The oldest go first; nobody clicks a notification from hundreds ago
    if (handlers.size > KEEP_HANDLERS) handlers.delete(handlers.keys().next().value as string)
  }
  if (onAction) {
    actionHandlers.set(id, onAction)
    if (actionHandlers.size > KEEP_HANDLERS)
      actionHandlers.delete(actionHandlers.keys().next().value as string)
  }
  const result = await window.hubbub.notify.show(id, opts).catch((err: unknown): NotifyResult => ({
    shown: false,
    reason: err instanceof Error ? err.message : String(err)
  }))
  if (result.shown) {
    useNotifyBlocked.setState({ reason: null })
  } else {
    handlers.delete(id)
    actionHandlers.delete(id)
    useNotifyBlocked.setState({ reason: result.reason })
    if (!told) {
      told = true
      showToast(t('notices:notifications.notShown', { error: result.reason }), 'error')
    }
  }
  return result
}
