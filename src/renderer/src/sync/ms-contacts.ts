import type { ContactDraft, Contact } from '@renderer/lib/contacts'
import {
  graphContact,
  graphContactBody,
  isMsHref,
  msBook,
  parseMsHref,
  type GraphContact
} from '@renderer/lib/graph-map'
import { t } from '@renderer/i18n'
import { showToast, setApp } from '@renderer/store/app'
import { contactKey, setContactLists, updateContacts } from '@renderer/store/contacts'
import { graph, graphAll, msAccount, msAccountsOf, msErrorText, setMsError } from './microsoft'

// A Microsoft account's contacts in Contacts ("Microsoft contacts"): read from Graph with the server the
// account shows with, written back there (new, changed, deleted).

const FIELDS =
  'id,displayName,givenName,surname,emailAddresses,businessPhones,homePhones,mobilePhone,companyName,jobTitle,businessAddress,homeAddress,businessHomePage,birthday,personalNotes,categories,changeKey'
/** Read again when Contacts is opened after this long */
const MAX_AGE = 5 * 60_000
const readAt = new Map<string, number>()

/** Reads the contacts of the Microsoft accounts kept with a server (again after a while, or `force`) */
export async function loadMsContacts(serverId: string, force = false): Promise<void> {
  const accounts = msAccountsOf(serverId, 'contacts')
  // Accounts gone or switched off: their contacts go too
  updateContacts(serverId, (c) => {
    for (const id of Object.keys(c.ms ?? {}))
      if (!accounts.some((a) => a.id === id)) setContactLists(c, { ms: { id, contacts: null } })
  })
  await Promise.all(
    accounts.map(async (a) => {
      if (!force && Date.now() - (readAt.get(a.id) ?? 0) < MAX_AGE) return
      readAt.set(a.id, Date.now())
      try {
        const list = await graphAll<GraphContact>(
          a.id,
          '/me/contacts',
          { $top: 200, $select: FIELDS },
          10_000
        )
        const contacts = list.map((g) => graphContact(g, a.id)).filter((c): c is Contact => !!c)
        updateContacts(serverId, (c) => setContactLists(c, { ms: { id: a.id, contacts } }))
        setMsError(`${a.id}/contacts`, undefined)
      } catch (err) {
        readAt.delete(a.id)
        setMsError(`${a.id}/contacts`, msErrorText(err))
      }
    })
  )
}

/** Whether a contact or address book is a Microsoft account's */
export const isMsContact = (bookOrHref: string | undefined): boolean => isMsHref(bookOrHref)

/** The Microsoft address books shown with a server: their path and name */
export function msBooks(accountIds: string[]): { href: string; name: string }[] {
  const many = accountIds.length > 1
  return accountIds.map((id) => {
    const a = msAccount(id)
    return {
      href: msBook(id),
      name:
        many && a ? t('notices:microsoft.contactsOf', { email: a.email }) : t('notices:microsoft.contacts')
    }
  })
}

/** Saves a Microsoft contact: a change, or a new one in the account's book. Its key, or null */
export async function saveMsContact(
  serverId: string,
  contact: Contact | undefined,
  draft: ContactDraft,
  book: string
): Promise<string | null> {
  const ms = parseMsHref(contact?.href ?? book)?.ms
  const id = contact?.href ? parseMsHref(contact.href)?.id : undefined
  if (!ms) return null
  try {
    const saved = await graph<GraphContact>(ms, {
      method: id ? 'PATCH' : 'POST',
      path: id ? `/me/contacts/${encodeURIComponent(id)}` : '/me/contacts',
      body: graphContactBody(draft)
    })
    const mapped = graphContact(saved, ms)
    if (!mapped) return null
    updateContacts(serverId, (c) => {
      const list = (c.ms?.[ms] ?? []).filter((x) => x.uid !== mapped.uid)
      setContactLists(c, { ms: { id: ms, contacts: [...list, mapped] } })
      c.open = contactKey(mapped)
      c.editing = null
      c.newDraft = undefined
    })
    return contactKey(mapped)
  } catch (err) {
    showToast(t('notices:microsoft.contactNotSaved', { error: msErrorText(err) }), 'error')
    return null
  }
}

export function deleteMsContact(serverId: string, contact: Contact): void {
  const ref = contact.href ? parseMsHref(contact.href) : null
  if (!ref?.id) return
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:microsoft.deleteContact.title', { name: contact.name }),
      body: t('notices:microsoft.deleteContact.body'),
      confirmLabel: t('common:actions.delete'),
      danger: true,
      onConfirm: () =>
        void graph(ref.ms, { method: 'DELETE', path: `/me/contacts/${encodeURIComponent(ref.id!)}` })
          .catch((err: unknown) => {
            if ((err as { status?: number }).status !== 404) throw err
          })
          .then(() =>
            updateContacts(serverId, (c) => {
              setContactLists(c, {
                ms: { id: ref.ms, contacts: (c.ms?.[ref.ms] ?? []).filter((x) => x.uid !== contact.uid) }
              })
              if (c.open === contactKey(contact)) c.open = null
              c.editing = null
            })
          )
          .catch((err: unknown) =>
            showToast(t('notices:microsoft.contactNotDeleted', { error: msErrorText(err) }), 'error')
          )
    }
  })
}
