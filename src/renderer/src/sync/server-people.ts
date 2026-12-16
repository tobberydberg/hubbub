import { useMemo } from 'react'
import { nextcloud, type ServerUser } from '@renderer/api/nextcloud'
import { mergeEveryone, parseContacts, serverPerson, type Contact } from '@renderer/lib/contacts'
import { useApp } from '@renderer/store/app'
import { contactsOf, setContactLists, updateContacts, useContacts } from '@renderer/store/contacts'
import { useMsShown } from './microsoft'

// The people on a server, for Contacts: the users the server lets you see, read a page at a time in the
// background (a server can have thousands), and searched for on the server while not all of them are read.
// Someone's card (phone, company, picture) is read from the server's address book when they're opened.

const PAGE = 200
/** 10,000 people; beyond that, searching finds them */
const MAX_PAGES = 50
/** Read again when Contacts is opened after this long */
const MAX_AGE = 10 * 60_000

const running = new Map<string, Promise<void>>()
const readAt = new Map<string, number>()
const cards = new Set<string>()

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The server's address book of its users, where they're listed */
const peopleBook = (accountId: string): string =>
  contactsOf(accountId).books?.find((b) => b.generated === 'system')?.href ?? `${accountId}:people`

/** Adds users found to the people known (keeping what was read of their cards) */
function addPeople(accountId: string, users: ServerUser[], replace = false): void {
  const book = peopleBook(accountId)
  updateContacts(accountId, (c) => {
    const known = new Map(c.people.map((p) => [p.userId!, p]))
    const next = replace ? new Map<string, Contact>() : new Map(known)
    for (const u of users) {
      const had = known.get(u.id)
      next.set(u.id, had ? { ...had, name: u.name || had.name } : serverPerson(u, book))
    }
    setContactLists(c, { people: [...next.values()] })
  })
}

/** Reads the server's users a page at a time, showing them as they come (again after a while) */
export function loadServerPeople(accountId: string): Promise<void> {
  const busy = running.get(accountId)
  if (busy) return busy
  const state = contactsOf(accountId).peopleState
  if (state && !state.loading && Date.now() - (readAt.get(accountId) ?? 0) < MAX_AGE) return Promise.resolve()
  const first = !contactsOf(accountId).people.length
  const run = (async () => {
    updateContacts(accountId, (c) => {
      c.peopleState = { complete: c.peopleState?.complete ?? false, loading: true }
    })
    const api = nextcloud(accountId)
    const all: ServerUser[] = []
    let complete = false
    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        if (!useApp.getState().accounts[accountId]) return
        const { users, count } = await api.users('', page, PAGE)
        all.push(...users)
        // The first time they show as they come; read again, they're swapped in at the end
        if (first) addPeople(accountId, users)
        if (count < PAGE) {
          complete = true
          break
        }
      }
      if (!first) addPeople(accountId, all, true)
      readAt.set(accountId, Date.now())
      updateContacts(accountId, (c) => {
        c.peopleState = { complete, loading: false }
      })
    } catch (err) {
      updateContacts(accountId, (c) => {
        c.peopleState = { complete: false, loading: false, error: errorText(err) }
      })
    }
  })().finally(() => running.delete(accountId))
  running.set(accountId, run)
  return run
}

/** Looks for people on the server, when not all of them are read: those found are added */
export async function searchServerPeople(accountId: string, query: string): Promise<void> {
  const q = query.trim()
  if (q.length < 2 || contactsOf(accountId).peopleState?.complete) return
  const { users } = await nextcloud(accountId).users(q, 1, 50)
  if (users.length) addPeople(accountId, users)
}

/**
 * Whether one of your contacts is someone on the server, by their addresses, when not all of the server's
 * users are read yet: found, they're added, and the contact shows with Message and Call
 */
export async function findServerPerson(accountId: string, contact: Contact): Promise<void> {
  const state = contactsOf(accountId).peopleState
  if (!state || state.complete || state.loading || contact.userId) return
  for (const e of contact.emails.slice(0, 3)) {
    const email = e.value.toLowerCase()
    const { users } = await nextcloud(accountId).users(email, 1, 10)
    const found = users.find((u) => u.email?.toLowerCase() === email)
    if (found) return addPeople(accountId, [found])
  }
}

/** Someone's card from the server's address book: their phone, company, address and picture */
export async function loadPersonCard(accountId: string, userId: string): Promise<void> {
  const key = `${accountId}/${userId}`
  const book = contactsOf(accountId).books?.find((b) => b.generated === 'system')
  if (!book || cards.has(key)) return
  cards.add(key)
  try {
    const [card] = parseContacts(await window.hubbub.contacts(accountId, book.href, userId), book)
    if (!card) return
    updateContacts(accountId, (c) => {
      setContactLists(c, {
        people: c.people.map((p) =>
          p.userId === userId
            ? // Kept as listed (its key stays), with what the card says
              {
                ...card,
                href: undefined,
                etag: undefined,
                vcard: undefined,
                uid: p.uid,
                userId,
                name: card.name || p.name,
                emails: card.emails.length ? card.emails : p.emails
              }
            : p
        )
      })
    })
  } catch {
    cards.delete(key)
  }
}

const NO_CONTACTS: Contact[] = []
const NO_MS: Record<string, Contact[]> = {}

/**
 * Everyone and the server's people, with your contacts of server users as one entry each, and the
 * Microsoft contacts shown with the server. In a Microsoft account's hub: only its contacts
 */
export function useEveryone(accountId: string): { all: Contact[]; server: Contact[] } {
  const saved = useContacts((s) => s.accounts[accountId]?.saved) ?? NO_CONTACTS
  const people = useContacts((s) => s.accounts[accountId]?.people) ?? NO_CONTACTS
  const ms = useContacts((s) => s.accounts[accountId]?.ms) ?? NO_MS
  const shown = useMsShown(accountId, 'contacts')
  const userId = useApp((s) => s.accounts[accountId]?.user?.id)
  const email = useApp((s) => s.accounts[accountId]?.user?.email)
  const key = `${shown.onlyMs}|${shown.accounts.join(',')}`
  return useMemo(() => {
    const list = shown.accounts.flatMap((id) => ms[id] ?? [])
    const me = { userId, emails: email ? [email] : [] }
    return shown.onlyMs ? mergeEveryone(list, [], me) : mergeEveryone([...saved, ...list], people, me)
    // `key` stands for what's shown
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, people, ms, key, userId, email])
}
