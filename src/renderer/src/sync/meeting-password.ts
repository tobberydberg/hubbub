import { talk } from '@renderer/api/talk'
import { localPassword, passwordProblem } from '@renderer/lib/meeting-password'
import { RoomType } from '@shared/talk-types'
import { hasFeature, useApp, type AccountState } from '@renderer/store/app'
import { getSync } from './engine'

// The password guests need to join a meeting by its link: made up, set on the conversation (which then
// takes guests by its link), changed and removed.

/** The server wants a password on every conversation guests can join by the link */
export const passwordsForced = (account: AccountState | undefined): boolean =>
  !!account?.caps?.config.conversations?.['force-passwords']

/** A password the server's policy accepts (made by its password_policy app), else a strong one made here */
export async function generatePassword(accountId: string): Promise<string> {
  try {
    return await talk(accountId).generatePassword()
  } catch {
    return localPassword()
  }
}

/**
 * Sets the password guests need on a conversation, letting guests join by its link when they couldn't
 * yet. Rejects with the server's reason (its password policy), in words for the user.
 */
export async function setGuestPassword(accountId: string, token: string, password: string): Promise<void> {
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const api = talk(accountId)
  const room = useApp.getState().accounts[accountId]?.rooms[token] ?? (await api.room(token))
  if (room.type === RoomType.Public) await api.setPassword(token, password)
  else {
    // Public with the password at once, so the link never works without it
    await api.setPublic(token, true, password)
    // Older servers make it public and leave the password out: set after, else members only again
    if (!(await api.room(token)).hasPassword) {
      try {
        await api.setPassword(token, password)
      } catch (err) {
        await api.setPublic(token, false).catch(() => undefined)
        throw err
      }
    }
  }
  void getSync(accountId)?.refreshRooms()
}

/**
 * A new public conversation with the password guests need. Rejects with the server's reason when it
 * refuses the password, and nothing is made. Older servers (before Talk 20.1) set the password right
 * after: when they refuse it there, the conversation stays for members only and `refused` says why.
 */
export async function createWithPassword(
  accountId: string,
  body: { roomName: string; objectType?: string; objectId?: string },
  password: string
): Promise<{ token: string; refused?: string }> {
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const api = talk(accountId)
  const account = useApp.getState().accounts[accountId]
  if (hasFeature(account, 'conversation-creation-password')) {
    return { token: (await api.createRoom({ roomType: RoomType.Public, ...body, password })).token }
  }
  const room = await api.createRoom({ roomType: RoomType.Group, ...body })
  try {
    await setGuestPassword(accountId, room.token, password)
    return { token: room.token }
  } catch (err) {
    return { token: room.token, refused: err instanceof Error ? err.message : String(err) }
  }
}
