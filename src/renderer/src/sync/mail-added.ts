import type { ImapSettings } from '@shared/ipc'
import { isAddedMail } from '@shared/mail'
import type { MailBackendKind } from '@renderer/api/mail'
import {
  homeServer,
  moved,
  prefsWithoutAdded,
  shownIn,
  withServers,
  withSkip,
  withUnified,
  type AddedMailAccount,
  type AddedMailKind
} from '@renderer/lib/mail-added'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { forgetKeptOf } from './mail-offline'
import { sourceOf } from './mail-invitations'

// The mail accounts added in Hubbub (see lib/mail-added.ts): adding, choosing where each shows, and
// removing one. Mail reads them again when that changes (see onAddedMailChanged).

const listeners: (() => void)[] = []

/** Calls back when the added accounts, or where they show, change */
export function onAddedMailChanged(fn: () => void): void {
  listeners.push(fn)
}

const changed = (): void => listeners.forEach((fn) => fn())

const setList = (fn: (list: AddedMailAccount[]) => AddedMailAccount[]): void => {
  const prefs = usePrefs.getState()
  prefs.set({ mailAdded: fn(prefs.mailAdded) })
  changed()
}

/** An account in the list, if it's there */
export const addedAccount = (id: string): AddedMailAccount | undefined =>
  usePrefs.getState().mailAdded.find((a) => a.id === id)

/** Whether a mail account is an added one that has been removed since */
export const addedMailGone = (account: string): boolean => isAddedMail(account) && !addedAccount(account)

/** The kind of mail a mail account of a server's Mail is: the server's own, or an added account's */
export const kindFor = (accountId: string, account: string | undefined): MailBackendKind =>
  isAddedMail(account) ? 'added' : sourceOf(accountId)

/** Who the main process keeps a mail server account's mail under: the server, or the added account */
export const mailServerKey = (accountId: string, account: string | undefined): string =>
  account && isAddedMail(account) ? account : accountId

/** The servers whose Mail shows an added account, in their order */
export const serversShowing = (id: string): string[] => {
  const a = addedAccount(id)
  return a ? useApp.getState().accountOrder.filter((s) => shownIn(a, s)) : []
}

/**
 * Whether what happens once for a mail account (a notification of new mail, a hit in search) happens in
 * this server's Mail: always for its own accounts, for an added one in the first server showing it
 */
export function onceHere(accountId: string, account: string): boolean {
  if (!isAddedMail(account)) return true
  const a = addedAccount(account)
  return !!a && homeServer(a, useApp.getState().accountOrder) === accountId
}

/**
 * Saves a new account (its settings checked first) and lists it: its password goes to the keychain with
 * the settings, in the main process
 */
export async function addAccount(
  id: string,
  kind: AddedMailKind,
  settings: ImapSettings,
  password: string
): Promise<void> {
  await window.hubbub.imap.set(id, settings, password)
  setList((list) => [
    ...list.filter((a) => a.id !== id),
    { id, kind, email: settings.email ?? settings.username }
  ])
}

/** Its settings changed: the list says its address as it is now, and Mail reads it again */
export function settingsSaved(id: string, email: string): void {
  setList((list) => list.map((a) => (a.id === id && email ? { ...a, email } : a)))
}

/** The servers whose Mail shows the account (`null`: every server's) */
export const setShownIn = (id: string, servers: string[] | null): void =>
  setList((list) => withServers(list, id, servers))

/** A mail account in a server's All inboxes, or left out (an added one's choice is for every server) */
export function setInUnified(serverId: string | undefined, account: string, on: boolean): void {
  if (isAddedMail(account)) return setList((list) => withUnified(list, account, on))
  if (!serverId) return
  const prefs = usePrefs.getState()
  prefs.set({ mailUnifiedSkip: withSkip(prefs.mailUnifiedSkip, serverId, account, on) })
  changed()
}

/** One place up or down */
export const moveAccount = (id: string, by: -1 | 1): void => setList((list) => moved(list, id, by))

/**
 * Removes an account from Hubbub: its settings and password, what's kept of it on this computer, its
 * messages to send later, and its name and addresses here. Its mail stays on its server.
 */
export async function removeAccount(id: string): Promise<void> {
  const servers = useApp.getState().accountOrder
  await window.hubbub.mail.forgetAdded(id)
  for (const s of servers) await forgetKeptOf(s, 'added', id).catch(() => undefined)
  const prefs = usePrefs.getState()
  // Its labels made here and their colours, kept under its id
  const { [id]: _labels, ...labels } = prefs.mailLabels
  const { [id]: _colors, ...colors } = prefs.mailLabelColors
  prefs.set({ ...prefsWithoutAdded(prefs, id), mailLabels: labels, mailLabelColors: colors })
  changed()
}
