import { t } from '@renderer/i18n'
import {
  parseAddressBooks,
  readAddressBook,
  writeVcard,
  type Contact,
  type ContactDraft
} from '@renderer/lib/contacts'
import { setApp, showToast } from '@renderer/store/app'
import { contactKey, contactsOf, setContactLists, updateContacts } from '@renderer/store/contacts'
import { forgetContacts } from './contacts'
import { loadServerPeople } from './server-people'
import { msShown } from './microsoft'
import { deleteMsContact, isMsContact, loadMsContacts, saveMsContact } from './ms-contacts'
import { msBook } from '@renderer/lib/graph-map'

// Contacts in Hubbub: your address books with everyone in them, and writing contacts (new ones, changes,
// deleting). The server's users are read apart, a page at a time (see server-people). Every change is saved in Nextcloud right away, and only over the version
// that was read: one changed elsewhere meanwhile is read again instead of overwritten.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * The address books you can add contacts to (not the server's users or the recently contacted), with the
 * Microsoft accounts' shown; in a Microsoft account's hub, only its own
 */
export function writableBooks(accountId: string): string[] {
  const ms = msShown(accountId, 'contacts')
  const own = ms.onlyMs
    ? []
    : (contactsOf(accountId).books ?? []).filter((b) => !b.generated).map((b) => b.href)
  return [...own, ...ms.accounts.map(msBook)]
}

/** Reads every address book again (keeping the contact open, when it's still there) */
export async function loadAddressBooks(accountId: string): Promise<void> {
  try {
    const books = parseAddressBooks(await window.hubbub.addressBooks(accountId))
    const all: Contact[] = []
    const failed: string[] = []
    const unreadable: Record<string, number> = {}
    // The server's own address book of its users can hold thousands, with their pictures: they're read
    // as people instead, a page at a time
    for (const book of books.filter((b) => b.generated !== 'system')) {
      try {
        const read = readAddressBook(await window.hubbub.contacts(accountId, book.href), book)
        all.push(...read.contacts)
        if (read.unreadable) unreadable[book.href] = read.unreadable
      } catch {
        failed.push(book.name)
      }
    }
    updateContacts(accountId, (c) => {
      c.books = books
      c.unreadable = unreadable
      setContactLists(c, { saved: all })
      c.error = failed.length ? t('notices:contacts.booksUnread', { names: failed.join(', ') }) : undefined
      if (c.open && !c.contacts.some((x) => contactKey(x) === c.open)) {
        c.open = null
        if (c.editing === 'open') c.editing = null
      }
    })
    // The people on the server, read apart (again when it's been a while), and Microsoft contacts
    void loadServerPeople(accountId)
    void loadMsContacts(accountId)
  } catch (err) {
    updateContacts(accountId, (c) => {
      c.books = c.books ?? []
      c.error = errorText(err)
    })
  }
}

/** Saves the form: a change to the contact, or a new one in `book`. Its key, or null when it wasn't saved */
export async function saveContact(
  accountId: string,
  contact: Contact | undefined,
  draft: ContactDraft,
  book?: string
): Promise<string | null> {
  if (isMsContact(contact?.href ?? book ?? (contact ? undefined : writableBooks(accountId)[0])))
    return saveMsContact(accountId, contact, draft, contact?.book ?? book ?? writableBooks(accountId)[0])
  const uid = crypto.randomUUID()
  const href =
    contact?.href ?? `${(book ?? writableBooks(accountId)[0] ?? '').replace(/\/?$/, '/')}${uid}.vcf`
  if (!contact && !(book ?? writableBooks(accountId)[0])) {
    showToast(t('notices:contacts.noBook'), 'error')
    return null
  }
  try {
    const body = writeVcard(draft, contact?.vcard, new Date(), uid)
    const res = await window.hubbub.saveContact(accountId, {
      method: 'PUT',
      href,
      body,
      etag: contact?.etag ?? null
    })
    if (res.status === 412) {
      showToast(t('notices:contacts.changedElsewhere'), 'error')
      // The form had the old version: closed, so the change is made again on the newest
      updateContacts(accountId, (c) => {
        c.editing = null
      })
      await loadAddressBooks(accountId)
      return null
    }
    if (res.status === 403) throw new Error(t('notices:contacts.readOnlyBook'))
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    forgetContacts(accountId)
    await loadAddressBooks(accountId)
    updateContacts(accountId, (c) => {
      c.open = href
      c.editing = null
    })
    return href
  } catch (err) {
    showToast(t('notices:contacts.saveFailed', { error: errorText(err) }), 'error')
    return null
  }
}

export function deleteContact(accountId: string, contact: Contact): void {
  if (isMsContact(contact.href)) return deleteMsContact(accountId, contact)
  if (!contact.href) return
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:contacts.deleteTitle', { name: contact.name }),
      body: t('notices:contacts.deleteBody'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: () =>
        void (async () => {
          try {
            const res = await window.hubbub.saveContact(accountId, {
              method: 'DELETE',
              href: contact.href!,
              etag: contact.etag ?? null
            })
            if (res.status === 412) {
              showToast(t('notices:contacts.changedNotDeleted'), 'error')
            } else if (res.status >= 300 && res.status !== 404) {
              throw new Error(res.status === 403 ? t('notices:contacts.readOnlyBook') : `HTTP ${res.status}`)
            }
            forgetContacts(accountId)
            updateContacts(accountId, (c) => {
              if (c.open === contactKey(contact)) c.open = null
              c.editing = null
            })
            await loadAddressBooks(accountId)
          } catch (err) {
            showToast(t('notices:contacts.deleteFailed', { error: errorText(err) }), 'error')
          }
        })()
    }
  })
}

/** A meeting with the contact: the new-event dialog with them invited */
export function inviteToMeeting(accountId: string, contact: Contact): void {
  const email = contact.emails[0]?.value
  if (!email) return
  setApp({
    modal: {
      type: 'event-edit',
      accountId,
      template: {
        title: '',
        location: '',
        description: '',
        reminder: null,
        attendees: [{ name: contact.name, email }]
      }
    }
  })
}
