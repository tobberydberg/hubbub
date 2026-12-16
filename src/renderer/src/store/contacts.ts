import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { MailSender } from '@shared/ipc'
import type { AddressBook, Contact, ContactDraft } from '@renderer/lib/contacts'

// What Contacts shows for each server: its address books with their contacts, the people on the server,
// which ones are shown (everyone, one address book, a group, or the people on the server), and the contact
// open (or being written).

export type ContactsFilter =
  | { kind: 'all' }
  | { kind: 'book'; href: string }
  | { kind: 'group'; name: string }
  | { kind: 'server' }
  | { kind: 'suggested' }
  /** A Microsoft account's company directory (read from Graph as it's looked at, not kept here) */
  | { kind: 'directory'; ms: string }

export interface ContactsAccount {
  books: AddressBook[] | null
  /** Everyone known: the contacts in your address books and the server's users read so far */
  contacts: Contact[]
  /** The contacts in your address books */
  saved: Contact[]
  /** The server's users read so far (a page at a time), and those found by searching */
  people: Contact[]
  /** The contacts of Microsoft accounts read with this server, by account */
  ms: Record<string, Contact[]>
  /** Reading the server's users: all of them read (else searching asks the server), or still reading */
  peopleState?: { complete: boolean; loading: boolean; error?: string }
  error?: string
  /** Cards that couldn't be read, by address book (its href), to say so */
  unreadable?: Record<string, number>
  filter: ContactsFilter
  /** The contact open: its key (see contactKey) */
  open: string | null
  /** Being written: a change to the open contact, or a new one */
  editing: 'open' | 'new' | null
  /** What a new contact starts with (from a suggestion) */
  newDraft?: ContactDraft
  /** Suggested contacts from mail: null while they are read */
  suggestions?: { list: MailSender[] | null; error?: string; at?: number }
  /** The suggestion open (its address) */
  suggestion?: string | null
  /** Suggestions ticked, to add to a mail rule together */
  picked?: string[]
}

export const contactKey = (c: Contact): string => c.href ?? `${c.book}#${c.uid}`

export const useContacts = create<{ accounts: Record<string, ContactsAccount> }>()(
  immer(() => ({ accounts: {} }))
)

const fresh = (): ContactsAccount => ({
  books: null,
  contacts: [],
  saved: [],
  people: [],
  ms: {},
  filter: { kind: 'all' },
  open: null,
  editing: null
})

export const contactsOf = (accountId: string): ContactsAccount =>
  useContacts.getState().accounts[accountId] ?? fresh()

export function updateContacts(accountId: string, fn: (c: ContactsAccount) => void): void {
  useContacts.setState((s) => {
    s.accounts[accountId] ??= fresh()
    fn(s.accounts[accountId])
  })
}

const byName = (a: Contact, b: Contact): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

/** Sets your contacts, the server's users read and/or a Microsoft account's contacts, and everyone from them */
export function setContactLists(
  c: ContactsAccount,
  lists: { saved?: Contact[]; people?: Contact[]; ms?: { id: string; contacts: Contact[] | null } }
): void {
  if (lists.saved) c.saved = lists.saved
  if (lists.people) c.people = lists.people
  if (lists.ms) {
    c.ms ??= {}
    if (lists.ms.contacts) c.ms[lists.ms.id] = lists.ms.contacts
    else delete c.ms[lists.ms.id]
  }
  c.contacts = [...c.saved, ...Object.values(c.ms ?? {}).flat(), ...c.people].sort(byName)
}
