import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import { ParticipantType, RoomType, type Participant, type Room } from '@shared/talk-types'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { getSync } from './engine'
import { sendMessage } from './actions'

// Moderating a conversation: the lobby, read-only, disappearing messages, what everyone may do,
// moderators, removing and banning people, and clearing the history. Every change is made on the
// server, then the conversation list is refreshed so the change shows everywhere.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Whether you moderate this conversation */
export function canModerate(room: Room | undefined): boolean {
  return (
    !!room &&
    (room.participantType === ParticipantType.Owner ||
      room.participantType === ParticipantType.Moderator ||
      room.participantType === ParticipantType.GuestModerator) &&
    room.type !== RoomType.OneToOne &&
    room.type !== RoomType.NoteToSelf &&
    room.type !== RoomType.OneToOneFormer
  )
}

export const isModeratorType = (type: number): boolean =>
  type === ParticipantType.Owner ||
  type === ParticipantType.Moderator ||
  type === ParticipantType.GuestModerator

/** Runs a change, tells the user when it fails, and refreshes the conversation; resolves with success */
export async function moderate(
  accountId: string,
  what: string,
  change: () => Promise<unknown>,
  done?: string
): Promise<boolean> {
  try {
    await change()
    if (done) showToast(done)
    void getSync(accountId)?.refreshRooms()
    return true
  } catch (err) {
    showToast(t('notices:moderation.failed', { what, error: errorText(err) }), 'error')
    return false
  }
}

export function confirmRemove(accountId: string, token: string, p: Participant, onDone: () => void): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:moderation.removeTitle', { name: p.displayName || p.actorId }),
      body: t('notices:moderation.removeBody'),
      confirmLabel: t('common:actions.remove'),
      danger: true,
      onConfirm: async () => {
        if (
          await moderate(accountId, t('notices:moderation.removing'), () =>
            talk(accountId).removeAttendee(token, p.attendeeId)
          )
        )
          onDone()
      }
    }
  })
}

export function confirmClearHistory(accountId: string, token: string, name: string): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:moderation.clearTitle', { name }),
      body: t('notices:moderation.clearBody'),
      confirmLabel: t('notices:moderation.clearConfirm'),
      danger: true,
      onConfirm: async () => {
        await moderate(
          accountId,
          t('notices:moderation.clearing'),
          () => talk(accountId).clearHistory(token),
          t('notices:moderation.cleared')
        )
      }
    }
  })
}

/** Whether you can't see the chat because the lobby is on and you're not a moderator */
export function inLobby(room: Room): boolean {
  return room.lobbyState === 1 && !isModeratorType(room.participantType) && !((room.permissions ?? 0) & 8)
}

export function useRoom(accountId: string, token: string): Room | undefined {
  return useApp((s) => s.accounts[accountId]?.rooms[token])
}

/**
 * Keeps a meeting conversation that Talk would otherwise delete (with its chat) some time after the
 * meeting: it's unbound from its meeting and becomes an ordinary conversation, which Hubbub still
 * lists under Meetings.
 */
export async function keepConversation(accountId: string, room: Room): Promise<boolean> {
  const ok = await moderate(
    accountId,
    t('notices:moderation.keeping'),
    () => talk(accountId).unbindFromObject(room.token),
    t('notices:moderation.kept', { name: room.displayName })
  )
  if (ok) {
    const prefs = usePrefs.getState()
    prefs.set({
      meetingOverrides: {
        ...prefs.meetingOverrides,
        [accountId]: { ...prefs.meetingOverrides[accountId], [room.token]: true }
      }
    })
  }
  return ok
}

/**
 * Asks the conversation's moderators in its chat to keep it (Talk lets only them): a message that
 * mentions them, sent once you've seen it and who gets it
 */
export async function askToKeep(accountId: string, room: Room, deletedAround: string): Promise<void> {
  try {
    const selfId = useApp.getState().accounts[accountId]?.user?.id
    const moderators = (await talk(accountId).participants(room.token)).filter(
      (m) =>
        m.actorType === 'users' &&
        m.actorId !== selfId &&
        (m.participantType === ParticipantType.Owner || m.participantType === ParticipantType.Moderator)
    )
    if (!moderators.length) {
      showToast(t('notices:moderation.noModerators'), 'error')
      return
    }
    const names = moderators.map((m) => m.displayName || m.actorId)
    // Posted in the chat for the moderators, in English (not Hubbub's UI)
    const said = `Could one of you keep this conversation? Otherwise Talk deletes it, chat and all, around ${deletedAround}. Moderators can keep it.`
    const message = `${said} ${moderators.map((m) => `@"${m.actorId}"`).join(' ')}`
    setApp({
      modal: {
        type: 'confirm',
        title: t('notices:moderation.askTitle'),
        body: t('notices:moderation.askBody', { names: listNames(names), message: said }),
        confirmLabel: t('notices:moderation.ask'),
        onConfirm: () =>
          void sendMessage(accountId, room.token, message)
            .then(() => showToast(t('notices:moderation.asked', { names: listNames(names) })))
            .catch((err) =>
              showToast(
                t('notices:moderation.askNotSent', {
                  error: err instanceof Error ? err.message : String(err)
                }),
                'error'
              )
            )
      }
    })
  } catch (err) {
    showToast(
      t('notices:moderation.moderatorsNotFound', { error: err instanceof Error ? err.message : String(err) }),
      'error'
    )
  }
}

/** "Bob", "Bob and Carol", "Bob, Carol and 2 others" */
function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  if (names.length === 2) return t('notices:moderation.names2', { a: names[0], b: names[1] })
  if (names.length === 3) return t('notices:moderation.names3', { a: names[0], b: names[1], c: names[2] })
  return t('notices:moderation.namesMore', { a: names[0], b: names[1], count: names.length - 2 })
}
