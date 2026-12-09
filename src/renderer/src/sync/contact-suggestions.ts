import type { MailSender } from '@shared/ipc'
import { talk } from '@renderer/api/talk'
import { t } from '@renderer/i18n'
import { draftOf } from '@renderer/lib/contacts'
import { splitName, suggestionsFrom } from '@renderer/lib/contact-suggestions'
import { useApp } from '@renderer/store/app'
import { contactsOf, updateContacts } from '@renderer/store/contacts'
import { usePrefs } from '@renderer/store/prefs'
import { sourceOf } from './mail-invitations'

// Suggested contacts: who sent you mail in the last half year, from your inbox (through Nextcloud Mail
// or the mail server, as Settings → Mail says), the most mails first, without who you know already.
// Only the senders are read, on this computer; nothing in the mailbox changes. Off unless switched on.

const LOOK_BACK_DAYS = 180
const PAGE = 100
const PAGES = 15

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export const suggestionsOn = (accountId: string): boolean =>
  !!usePrefs.getState().contactSuggestions[accountId]

export function setSuggestionsOn(accountId: string, on: boolean): void {
  const prefs = usePrefs.getState()
  prefs.set({ contactSuggestions: { ...prefs.contactSuggestions, [accountId]: on } })
  if (!on)
    updateContacts(accountId, (c) => {
      c.suggestions = undefined
      if (c.filter.kind === 'suggested') c.filter = { kind: 'all' }
    })
}

/** Senders from Nextcloud Mail's inboxes, with your own addresses there */
async function nextcloudSenders(accountId: string): Promise<{ senders: MailSender[]; own: string[] }> {
  const api = talk(accountId)
  const since = Math.floor(Date.now() / 1000) - LOOK_BACK_DAYS * 86_400
  const senders: MailSender[] = []
  const own: string[] = []
  for (const account of await api.mailAccounts()) {
    own.push(account.emailAddress, ...(account.aliases ?? []).map((a) => a.alias))
    const { mailboxes } = await api.mailMailboxes(account.id)
    for (const inbox of mailboxes.filter((m) => m.specialRole === 'inbox')) {
      await api.mailSync(inbox.databaseId, false, 5 * 60_000).catch(() => undefined)
      let cursor: number | undefined
      for (let page = 0; page < PAGES; page++) {
        const messages = await api.mailMessages(inbox.databaseId, { limit: PAGE, since, cursor })
        for (const m of messages) {
          const from = m.from?.[0]
          if (from?.email)
            senders.push({ address: from.email, name: from.label, count: 1, last: (m.dateInt ?? 0) * 1000 })
        }
        cursor = messages[messages.length - 1]?.dateInt
        if (messages.length < PAGE || cursor === undefined) break
      }
    }
  }
  return { senders, own }
}

/**
 * Who sent you mail in the last half year (each with how many and the latest), from the mail account
 * Settings → Mail says, with your own addresses there. Also for suggestions while typing addresses.
 */
export async function inboxSenders(accountId: string): Promise<{ senders: MailSender[]; own: string[] }> {
  return sourceOf(accountId) === 'imap'
    ? {
        senders: await window.hubbub.imap.senders(accountId, { sinceDays: LOOK_BACK_DAYS }),
        own: [(await window.hubbub.imap.get(accountId))?.username ?? '']
      }
    : nextcloudSenders(accountId)
}

/** Reads the suggestions (again); kept until read again or Hubbub restarts */
export async function loadSuggestions(accountId: string): Promise<void> {
  if (!suggestionsOn(accountId)) return
  updateContacts(accountId, (c) => {
    c.suggestions = { list: null }
  })
  try {
    const { senders, own } = await inboxSenders(accountId)
    const me = useApp.getState().accounts[accountId]?.user?.email
    const dismissed = usePrefs.getState().dismissedSuggestions[accountId] ?? []
    const list = suggestionsFrom(
      senders,
      contactsOf(accountId).contacts,
      [...own, ...(me ? [me] : [])],
      dismissed
    )
    updateContacts(accountId, (c) => {
      c.suggestions = { list, at: Date.now() }
    })
  } catch (err) {
    updateContacts(accountId, (c) => {
      c.suggestions = {
        list: [],
        error:
          sourceOf(accountId) === 'imap'
            ? t('notices:contactSuggestions.serverUnread', { error: errorText(err) })
            : t('notices:contactSuggestions.nextcloudUnread', { error: errorText(err) })
      }
    })
  }
}

/** Not a contact to suggest again */
export function dismissSuggestion(accountId: string, address: string): void {
  const prefs = usePrefs.getState()
  const list = prefs.dismissedSuggestions[accountId] ?? []
  prefs.set({
    dismissedSuggestions: { ...prefs.dismissedSuggestions, [accountId]: [...list, address.toLowerCase()] }
  })
  updateContacts(accountId, (c) => {
    if (c.suggestions?.list) c.suggestions.list = c.suggestions.list.filter((s) => s.address !== address)
    if (c.suggestion === address) c.suggestion = null
  })
}

/** The contact form, filled in from a suggestion */
export function addSuggestion(accountId: string, s: MailSender): void {
  updateContacts(accountId, (c) => {
    c.newDraft = {
      ...draftOf(undefined),
      ...splitName(s.name, s.address),
      emails: [{ value: s.address, type: 'work' }]
    }
    c.editing = 'new'
    c.open = null
  })
}

/** After a suggestion became a contact, it's no longer one */
export function forgetSuggestion(accountId: string, address: string): void {
  updateContacts(accountId, (c) => {
    if (c.suggestions?.list)
      c.suggestions.list = c.suggestions.list.filter((s) => s.address !== address.toLowerCase())
    c.suggestion = null
  })
}
