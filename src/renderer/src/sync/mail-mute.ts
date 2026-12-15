import type { MailSummary } from '@shared/mail'
import { t } from '@renderer/i18n'
import {
  muteDecision,
  mutedThreadOf,
  noted,
  withMuted,
  withoutMuted,
  type MutedThread
} from '@renderer/lib/mail-mute'
import { conversations } from '@renderer/lib/mail-threads'
import { showToast } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { ownAddresses, setSeen } from './mail'

// Muting conversations from Mail (a conversation's menu): new messages in a muted one are marked read and
// kept out of notifications, until one is to you directly, which unmutes it (see lib/mail-mute.ts). Kept in
// the preferences, per server and mail account.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: MutedThread[] = []

export const mutedOf = (accountId: string, account: string): MutedThread[] =>
  usePrefs.getState().mailMuted[accountId]?.[account] ?? NONE

function keep(accountId: string, account: string, list: MutedThread[]): void {
  const prefs = usePrefs.getState()
  prefs.set({
    mailMuted: { ...prefs.mailMuted, [accountId]: { ...prefs.mailMuted[accountId], [account]: list } }
  })
}

/** Whether these messages' conversation is muted */
export const isMuted = (accountId: string, messages: MailSummary[]): boolean =>
  messages.some((m) => !!mutedThreadOf(mutedOf(accountId, m.account), m))

/** Mutes (or unmutes) the conversations these messages are in */
export function muteConversations(accountId: string, messages: MailSummary[], on: boolean): void {
  const groups = conversations(messages)
  for (const c of groups) {
    const account = c.messages[0]?.account
    if (!account) continue
    const oldestFirst = c.messages.slice().sort((a, b) => a.date - b.date)
    keep(
      accountId,
      account,
      on
        ? withMuted(mutedOf(accountId, account), oldestFirst, Date.now())
        : c.messages.reduce((list, m) => withoutMuted(list, m), mutedOf(accountId, account))
    )
  }
  showToast(t(on ? 'notices:mail.muted' : 'notices:mail.unmuted', { count: groups.length }))
}

/**
 * New mail in muted conversations: marked read and not told about, unless it's to you directly, which
 * unmutes its conversation. Returns the mail still to be told about.
 */
export function quietMuted(accountId: string, arrived: MailSummary[]): MailSummary[] {
  if (!arrived.length || !usePrefs.getState().mailMuted[accountId]) return arrived
  const own = ownAddresses(accountId)
  const quiet: MailSummary[] = []
  for (const m of arrived) {
    const list = mutedOf(accountId, m.account)
    const what = muteDecision(list, m, own)
    if (what === 'not-muted') continue
    const thread = mutedThreadOf(list, m)
    if (what === 'unmute') {
      keep(accountId, m.account, withoutMuted(list, m))
      window.hubbub.diagnostics.log('info', 'Mail: a muted conversation unmuted by a message to you')
      continue
    }
    if (thread) keep(accountId, m.account, noted(list, thread, m))
    quiet.push(m)
  }
  if (quiet.length) void setSeen(accountId, quiet, true, true)
  return arrived.filter((m) => !quiet.includes(m))
}
