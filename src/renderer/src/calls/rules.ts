import { t } from '@renderer/i18n'
import type { Room, TalkCapabilities } from '@shared/talk-types'

/** Why calls in this conversation can't be made in Hubbub, or null if they can. */
export function callUnsupportedReason(caps: TalkCapabilities | undefined, room: Room): string | null {
  if (!caps) return t('notices:callRules.notConnected')
  const config = caps.config.call as { enabled?: boolean; 'end-to-end-encryption'?: boolean } | undefined
  if (config?.enabled === false) return t('notices:callRules.callsOff')
  if (!caps.features.includes('signaling-v3')) return t('notices:callRules.newerTalk')
  if (config?.['end-to-end-encryption']) return t('notices:callRules.e2ee')
  if (room.remoteServer) return t('notices:callRules.federated')
  return null
}

/**
 * Whether a call that started in `room` since the last refresh should ring. Calls we started
 * ourselves, silent calls and conversations with call notifications off don't ring.
 */
export function shouldRing(before: Room | undefined, room: Room, selfId: string | undefined): boolean {
  if (!room.hasCall || before?.hasCall) return false
  if (room.notificationCalls === 0) return false
  const last = Array.isArray(room.lastMessage) ? undefined : room.lastMessage
  if (last?.systemMessage !== 'call_started') return true
  if (last.silent) return false
  return !(last.actorType === 'users' && last.actorId === selfId)
}
