import { t } from '@renderer/i18n'
import { create } from 'zustand'
import { talk } from '@renderer/api/talk'
import { draftOf, writeVcard, type Contact } from '@renderer/lib/contacts'
import { isVipGroup, vipCard, withVip } from '@renderer/lib/vip'
import { showToast, useApp } from '@renderer/store/app'
import { writableBooks, loadAddressBooks } from './contact-book'
import { forgetContacts, loadContacts } from './contacts'
import { emailsOf } from './person'

// VIPs: people marked with the group "VIP" on their card in your Nextcloud address book. Hubbub knows them by
// their addresses, and by their user on the server (from the card, or found by address), to show a star
// next to them and let them through during focus time.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

interface VipSet {
  emails: string[]
  users: string[]
}

export const useVip = create<{ accounts: Record<string, VipSet> }>(() => ({ accounts: {} }))

const EMPTY: VipSet = { emails: [], users: [] }

/** Reads who's a VIP again (after a change, or when contacts were read again) */
export async function refreshVip(accountId: string): Promise<void> {
  const contacts = await loadContacts(accountId).catch(() => [] as Contact[])
  const vips = contacts.filter((c) => c.groups.some(isVipGroup))
  const emails = [...new Set(vips.flatMap((c) => c.emails.map((e) => e.value.toLowerCase())))]
  const users = new Set(vips.map((c) => c.linkedUser).filter((x): x is string => !!x))
  // Server users with a VIP's address
  await Promise.all(
    emails.map(async (email) => {
      const found = await talk(accountId)
        .autocompleteUsers(email, 3)
        .catch(() => [])
      const named = found.filter(
        (r) =>
          r.source === 'users' &&
          (
            r.subline ||
            (r as { shareWithDisplayNameUnique?: string }).shareWithDisplayNameUnique ||
            ''
          ).toLowerCase() === email
      )
      for (const r of named) users.add(r.id)
    })
  )
  useVip.setState((s) => ({ accounts: { ...s.accounts, [accountId]: { emails, users: [...users] } } }))
}

/** Whether someone is a VIP, by their user or address */
export function isVip(accountId: string, who: { userId?: string; email?: string }): boolean {
  const set = useVip.getState().accounts[accountId] ?? EMPTY
  return (
    (!!who.userId && set.users.includes(who.userId)) ||
    (!!who.email && set.emails.includes(who.email.toLowerCase()))
  )
}

export function useIsVip(accountId: string | undefined, who: { userId?: string; email?: string }): boolean {
  return useVip((s) => {
    const set = accountId ? s.accounts[accountId] : undefined
    if (!set) return false
    return (
      (!!who.userId && set.users.includes(who.userId)) ||
      (!!who.email && set.emails.includes(who.email.toLowerCase()))
    )
  })
}

/**
 * Marks someone a VIP, or not: the group "VIP" on their card in your address book (a new card when they have
 * none), or taken off every card of theirs.
 */
export async function setVip(
  accountId: string,
  who: { userId?: string; email?: string; name: string },
  on: boolean
): Promise<void> {
  try {
    const emails = await emailsOf(accountId, { userId: who.userId, email: who.email, name: who.name })
    const writable = new Set(writableBooks(accountId))
    if (!writable.size) await loadAddressBooks(accountId)
    const books = writableBooks(accountId)
    const contacts = await loadContacts(accountId)
    const theirs = contacts.filter(
      (c) =>
        books.includes(c.book) &&
        c.href &&
        ((who.userId && c.linkedUser === who.userId) ||
          c.emails.some((e) => emails.includes(e.value.toLowerCase())))
    )
    const change = theirs.filter((c) => c.groups.some(isVipGroup) !== on)
    for (const c of on ? change.slice(0, 1) : change) {
      const body = writeVcard({ ...draftOf(c), groups: withVip(c.groups, on) }, c.vcard)
      const res = await window.hubbub.saveContact(accountId, {
        method: 'PUT',
        href: c.href!,
        body,
        etag: c.etag ?? null
      })
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    }
    if (on && !theirs.length) {
      if (!books[0]) throw new Error(t('notices:vip.noBook'))
      const uid = crypto.randomUUID()
      const res = await window.hubbub.saveContact(accountId, {
        method: 'PUT',
        href: `${books[0].replace(/\/?$/, '/')}${uid}.vcf`,
        body: vipCard({ name: who.name, emails, userId: who.userId }, uid),
        etag: null
      })
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`)
    }
    forgetContacts(accountId)
    await refreshVip(accountId)
    void loadAddressBooks(accountId)
    showToast(on ? t('notices:vip.on', { name: who.name }) : t('notices:vip.off', { name: who.name }))
  } catch (err) {
    showToast(t('notices:vip.changeFailed', { error: errorText(err) }), 'error')
  }
}

let started = false

/** Reads the VIPs of each server once it's online */
export function startVip(): void {
  if (started) return
  started = true
  const done = new Set<string>()
  const check = (): void => {
    const s = useApp.getState()
    for (const id of s.accountOrder)
      if (!done.has(id) && s.accounts[id]?.status === 'online') {
        done.add(id)
        void refreshVip(id)
      }
  }
  useApp.subscribe(check)
  check()
  // Cards change elsewhere too
  setInterval(() => {
    for (const id of useApp.getState().accountOrder) void refreshVip(id)
  }, 15 * 60_000)
}
