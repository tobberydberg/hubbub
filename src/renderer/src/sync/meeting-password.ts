import { useEffect } from 'react'
import { create } from 'zustand'
import { talk } from '@renderer/api/talk'
import { localPassword, passwordProblem } from '@renderer/lib/meeting-password'
import type { KeptPasswordInfo } from '@shared/meeting-passwords'
import { RoomType } from '@shared/talk-types'
import { hasFeature, showToast, useApp, type AccountState } from '@renderer/store/app'
import { getSync } from './engine'

// The password guests need to join a meeting by its link: made up, set on the conversation (which then
// takes guests by its link), changed and removed. Talk keeps only a hash, so Hubbub keeps the passwords it
// sets, encrypted on this computer (main/meeting-passwords.ts), to show them again; here is only what's
// known about them, and a password is read when it's to be shown or copied.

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
export async function setGuestPassword(
  accountId: string,
  token: string,
  password: string,
  invite = false
): Promise<void> {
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
  await keepPassword(accountId, token, password, invite)
  void getSync(accountId)?.refreshRooms()
}

/** Removes the password: guests join by the link without one (where the server allows it) */
export async function removeGuestPassword(accountId: string, token: string): Promise<void> {
  await talk(accountId).setPassword(token, '')
  await forgetPassword(accountId, token)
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
  password: string,
  invite = false
): Promise<{ token: string; refused?: string }> {
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const api = talk(accountId)
  const account = useApp.getState().accounts[accountId]
  if (hasFeature(account, 'conversation-creation-password')) {
    const room = await api.createRoom({ roomType: RoomType.Public, ...body, password })
    await keepPassword(accountId, room.token, password, invite)
    return { token: room.token }
  }
  const room = await api.createRoom({ roomType: RoomType.Group, ...body })
  try {
    await setGuestPassword(accountId, room.token, password, invite)
    return { token: room.token }
  } catch (err) {
    return { token: room.token, refused: err instanceof Error ? err.message : String(err) }
  }
}

// --- Kept passwords ----------------------------------------------------------------------------------

/** Per account, the conversations with a kept password (not the passwords) */
export const useKeptPasswords = create<{ accounts: Record<string, Record<string, KeptPasswordInfo>> }>(
  () => ({ accounts: {} })
)

const vault = (): typeof window.hubbub.meetingPasswords | undefined =>
  typeof window === 'undefined' ? undefined : window.hubbub?.meetingPasswords

const loading = new Map<string, Promise<void>>()

/** Reads which conversations of an account have a kept password, once */
export function loadKept(accountId: string): Promise<void> {
  let p = loading.get(accountId)
  if (!p) {
    p = (vault()?.list(accountId) ?? Promise.resolve([]))
      .then((list) => {
        useKeptPasswords.setState((s) => ({
          accounts: { ...s.accounts, [accountId]: Object.fromEntries(list.map((k) => [k.token, k])) }
        }))
        forgetStale(accountId)
      })
      .catch(() => undefined)
    loading.set(accountId, p)
  }
  return p
}

/** What's kept for a conversation's password; undefined when nothing is (or not known yet) */
export function useKept(accountId: string, token: string | undefined): KeptPasswordInfo | undefined {
  useEffect(() => void loadKept(accountId), [accountId])
  return useKeptPasswords((s) => (token ? s.accounts[accountId]?.[token] : undefined))
}

function setKept(accountId: string, token: string, info: KeptPasswordInfo | null): void {
  useKeptPasswords.setState((s) => {
    const mine = { ...s.accounts[accountId] }
    if (info) mine[token] = info
    else delete mine[token]
    return { accounts: { ...s.accounts, [accountId]: mine } }
  })
}

/** Keeps a password Hubbub set, to show it again; says so when this computer can't keep it safely */
async function keepPassword(
  accountId: string,
  token: string,
  password: string,
  invite: boolean
): Promise<void> {
  await loadKept(accountId)
  const ok = await vault()
    ?.keep(accountId, token, password, invite)
    .catch(() => false)
  if (ok) setKept(accountId, token, { token, invite, at: Date.now() })
  else {
    setKept(accountId, token, null)
    showToast(
      'The password is set, but this computer can’t keep it safely to show it again. Note it down.',
      'error'
    )
  }
}

/** Forgets a kept password; `elsewhere` remembers it was set again elsewhere (so an invitation's is old) */
export async function forgetPassword(accountId: string, token: string, elsewhere = false): Promise<void> {
  setKept(accountId, token, elsewhere ? { token, invite: false, at: Date.now(), elsewhere } : null)
  await vault()
    ?.forget(accountId, token, elsewhere)
    .catch(() => undefined)
}

/** Whether the invitation gives the kept password (for a meeting without an event) */
export async function setKeptInvite(accountId: string, token: string, invite: boolean): Promise<void> {
  const kept = useKeptPasswords.getState().accounts[accountId]?.[token]
  if (!kept || kept.invite === invite) return
  setKept(accountId, token, { ...kept, invite })
  await vault()
    ?.setInvite(accountId, token, invite)
    .catch(() => undefined)
}

/** The kept password itself, read when it's to be shown or copied; null when there's none */
export async function keptPassword(accountId: string, token: string): Promise<string | null> {
  await loadKept(accountId)
  const kept = useKeptPasswords.getState().accounts[accountId]?.[token]
  if (!kept || kept.elsewhere) return null
  const password = await vault()
    ?.get(accountId, token)
    .catch(() => null)
  // Kept under another keychain, or gone: of no use any more
  if (!password) void forgetPassword(accountId, token)
  return password ?? null
}

/** Set again after Hubbub set it, by more than the clocks may differ: changed elsewhere */
const CHANGED_AFTER_MS = 2 * 60_000

/**
 * Forgets kept passwords the conversation no longer has, as far as can be told: guests can't join by
 * the link any more, it has no password now, or its last message says it was set again later.
 */
function forgetStale(accountId: string): void {
  const kept = useKeptPasswords.getState().accounts[accountId]
  const rooms = useApp.getState().accounts[accountId]?.rooms
  if (!kept || !rooms) return
  for (const k of Object.values(kept)) {
    const room = rooms[k.token]
    if (!room) continue
    const last = Array.isArray(room.lastMessage) ? undefined : room.lastMessage
    if (room.type !== RoomType.Public || room.hasPassword === false) void forgetPassword(accountId, k.token)
    else if (
      !k.elsewhere &&
      last?.systemMessage === 'password_set' &&
      last.timestamp * 1000 > k.at + CHANGED_AFTER_MS
    )
      void forgetPassword(accountId, k.token, true)
  }
}

// As conversations change (here or elsewhere), kept passwords they no longer have are forgotten
useApp.subscribe((s, prev) => {
  if (!vault()) return
  for (const [id, a] of Object.entries(s.accounts)) {
    if (a.rooms === prev.accounts[id]?.rooms || !Object.keys(a.rooms).length) continue
    if (useKeptPasswords.getState().accounts[id]) forgetStale(id)
    else void loadKept(id)
  }
})
