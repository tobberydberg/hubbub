import type { KeptPasswordInfo } from '@shared/meeting-passwords'
import { getAccount } from './accounts'
import {
  decryptSecret,
  encryptSecret,
  readJson,
  secretProtection,
  writeJson,
  type SecretKeeper
} from './storage'
import { mt } from './i18n'

// Passwords guests need to join meetings, as Hubbub set them. Talk keeps only a hash, so this is the one
// place they can be shown again. Each is encrypted with the system's keychain (safeStorage), per account
// and conversation; where there's no keychain nothing is kept, rather than keeping it readable. The
// window gets a password only when it asks for that one.

type Handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => void

const FILE = 'meeting-passwords.json'

interface Entry {
  /** The password, encrypted (base64) */
  value: string
  invite: boolean
  at: number
  /** Set again elsewhere: no value, only that */
  elsewhere?: boolean
}

/** Per account, per conversation token */
type Kept = Record<string, Record<string, Entry>>

let kept: Kept | null = null
const load = (): Kept => (kept ??= readJson<Kept>(FILE, {}))
const save = (): void => writeJson(FILE, load())

const entries = (): Entry[] => Object.values(load()).flatMap((mine) => Object.values(mine))

/** The passwords, read at startup */
export const meetingPasswordSecrets: SecretKeeper = {
  secrets: () => entries().flatMap((e) => (e.value ? [e.value] : [])),
  replace(old, fresh) {
    const found = entries().filter((e) => e.value === old)
    if (!found.length) return
    for (const e of found) e.value = fresh
    save()
  }
}

const TOKEN = /^[a-z0-9]{4,30}$/i

function account(id: unknown): string {
  if (typeof id !== 'string' || !getAccount(id)) throw new Error(mt('polish2.common.unknownAccount'))
  return id
}

function token(t: unknown): string {
  if (typeof t !== 'string' || !TOKEN.test(t)) throw new Error(mt('polish2.accounts.invalidConversation'))
  return t
}

const available = (): boolean => secretProtection() !== 'none'

function list(accountId: string): KeptPasswordInfo[] {
  return Object.entries(load()[accountId] ?? {}).map(([t, e]) => ({
    token: t,
    invite: e.invite,
    at: e.at,
    ...(e.elsewhere ? { elsewhere: true } : {})
  }))
}

function get(accountId: string, t: string): string | null {
  const entry = load()[accountId]?.[t]
  if (!entry?.value || !available()) return null
  try {
    return decryptSecret(entry.value, true)
  } catch {
    // Kept under another keychain (a copied profile): of no use any more
    return null
  }
}

async function keep(accountId: string, t: string, password: unknown, invite: unknown): Promise<boolean> {
  if (typeof password !== 'string' || !password || password.length > 200 || /[\r\n]/.test(password))
    throw new Error(mt('polish2.accounts.invalidPassword'))
  if (!available()) return false
  const secret = await encryptSecret(password)
  if (!secret.encrypted) return false
  const all = load()
  all[accountId] = {
    ...all[accountId],
    [t]: { value: secret.value, invite: !!invite, at: Date.now() }
  }
  save()
  return true
}

function setInvite(accountId: string, t: string, invite: unknown): void {
  const entry = load()[accountId]?.[t]
  if (!entry || entry.invite === !!invite) return
  entry.invite = !!invite
  save()
}

function forget(accountId: string, t: string, elsewhere: unknown): void {
  const mine = load()[accountId]
  if (elsewhere) {
    load()[accountId] = { ...mine, [t]: { value: '', invite: false, at: Date.now(), elsewhere: true } }
    return save()
  }
  if (!mine?.[t]) return
  delete mine[t]
  if (!Object.keys(mine).length) delete load()[accountId]
  save()
}

/** When an account is removed, its meetings' passwords go with it */
export function forgetMeetingPasswordsOf(accountId: string): void {
  if (!load()[accountId]) return
  delete load()[accountId]
  save()
}

export function registerMeetingPasswordIpc(handle: Handle): void {
  handle('meetingPw:available', () => available())
  handle('meetingPw:list', (a: string) => list(account(a)))
  handle('meetingPw:get', (a: string, t: string) => get(account(a), token(t)))
  handle('meetingPw:keep', (a: string, t: string, password: string, invite: boolean) =>
    keep(account(a), token(t), password, invite)
  )
  handle('meetingPw:setInvite', (a: string, t: string, invite: boolean) =>
    setInvite(account(a), token(t), invite)
  )
  handle('meetingPw:forget', (a: string, t: string, elsewhere?: boolean) =>
    forget(account(a), token(t), elsewhere)
  )
}
