import { useCallback, useEffect, useMemo, useState } from 'react'
import { isAddedMail, type MailAccountInfo, type MailLabelSet, type MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { labelName, spacedLabel } from '@renderer/lib/mail-folders'
import {
  cleanColor,
  defaultLabelColor,
  labelKey,
  labelRows,
  type LabelEntry,
  type LabelRow
} from '@renderer/lib/mail-labels'
import { t } from '@renderer/i18n'
import { setApp, showToast } from '@renderer/store/app'
import { mailOf, useMail } from '@renderer/store/mail'
import { setLabelProgress, useMailLabels } from '@renderer/store/mail-labels'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf, refreshMail, searchMail } from './mail'
import { sourceOf } from './mail-invitations'
import { mailServerKey } from './mail-added'

// Managing labels across a server's mail accounts: read from the servers (with colours and counts where
// they have them), shown in colour, renamed, recoloured, made and taken away; a label with the same name
// on several accounts is one label here, and changing it changes it on all of them. And how full each
// mailbox is.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * A label as shown: Nextcloud Mail's name for its tag, the shared labels' names, else its keyword. On the
 * mail account `account` (not Outlook's, whose categories are named as they are), "_" in a keyword shows as
 * spaces when chosen (Settings → Mail → Labels); without `account`, the keyword as it is.
 */
export const labelDisplay = (
  keyword: string,
  account?: string,
  spaces = usePrefs.getState().mailLabelSpaces
): string => {
  const name = ncTagNames.get(keyword) ?? labelName(keyword)
  if (name !== keyword || account === undefined || isMsMail(account)) return name
  return spacedLabel(keyword, spaces)
}

/** labelDisplay, as the setting for "_" changes */
export function useLabelDisplay(): (account: string, keyword: string) => string {
  const spaces = usePrefs((s) => s.mailLabelSpaces)
  return useCallback((account, keyword) => labelDisplay(keyword, account, spaces), [spaces])
}

/** A label's colour: the server's, else the one kept on this computer, else one of its own by its name */
export function labelColor(
  sets: Record<string, MailLabelSet> | undefined,
  local: Record<string, string> | undefined,
  account: string,
  keyword: string
): string {
  const kept = sets?.[account]?.labels.find((l) => l.keyword === keyword)?.color
  return (
    cleanColor(kept) ??
    (isMsMail(account) ? undefined : cleanColor(local?.[keyword])) ??
    defaultLabelColor(/^\$label\d$/i.test(keyword) ? keyword : labelDisplay(keyword))
  )
}

/** The colour of a label on a message, as it changes */
export function useLabelColors(accountId: string): (account: string, keyword: string) => string {
  const sets = useMailLabels((s) => s.sets[accountId])
  // (an added mail account's are kept under its own id)
  const local = usePrefs((s) => s.mailLabelColors)
  return useCallback(
    (account: string, keyword: string) =>
      labelColor(sets, local[mailServerKey(accountId, account)], account, keyword),
    [sets, local, accountId]
  )
}

/** A server's mail accounts: as Mail has them, else (Mail not opened yet) read for this */
export function useServerMailAccounts(accountId: string): MailAccountInfo[] | undefined {
  const shown = useMail((s) => s.accounts[accountId]?.accounts)
  const [read, setRead] = useState<MailAccountInfo[] | undefined>()
  useEffect(() => {
    if (shown) return
    let current = true
    void backendOf(accountId)
      .accounts()
      .then((list) => current && setRead(list))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, shown])
  return shown ?? read
}

/** Every label of the server's mail accounts, one row per name; those on the messages shown too */
export function useLabelRows(
  accountId: string,
  messages: MailSummary[] = [],
  accounts?: MailAccountInfo[]
): LabelRow[] {
  const sets = useMailLabels((s) => s.sets[accountId])
  const local = usePrefs((s) => s.mailLabelColors)
  const cached = usePrefs((s) => s.mailLabels)
  const shown = useMail((s) => s.accounts[accountId]?.accounts)
  const spaces = usePrefs((s) => s.mailLabelSpaces)
  return useMemo(() => {
    const entries: LabelEntry[] = []
    const add = (account: string, keyword: string, count?: number, name?: string): void => {
      entries.push({
        account,
        keyword,
        name: name ?? labelDisplay(keyword, account, spaces),
        color: labelColor(sets, local[mailServerKey(accountId, account)], account, keyword),
        ...(count !== undefined ? { count } : {})
      })
    }
    for (const a of accounts ?? shown ?? []) {
      const set = sets?.[a.id]
      for (const l of set?.labels ?? []) add(a.id, l.keyword, l.count, l.name)
      // Until the server has said: those made here (mail server accounts)
      if (!set && !isMsMail(a.id) && (sourceOf(accountId) === 'imap' || isAddedMail(a.id)))
        for (const k of cached[mailServerKey(accountId, a.id)] ?? []) add(a.id, k)
    }
    // On messages, where the server gives no list (a Microsoft account without the permission)
    const listed = new Set(entries.map((e) => `${e.account}\n${e.keyword}`))
    for (const m of messages)
      for (const k of m.labels) {
        const key = `${m.account}\n${k}`
        if (listed.has(key)) continue
        listed.add(key)
        add(m.account, k)
      }
    return labelRows(entries)
  }, [sets, local, cached, accounts, shown, messages, accountId, spaces])
}

/** The keyword a row has in an account (the one shown first, else the first) */
export const keywordIn = (row: LabelRow, account?: string): string =>
  (row.entries.find((e) => e.account === account) ?? row.entries[0]).keyword

/** A search for a label */
export const labelQuery = (keyword: string): string =>
  /[\s"]/.test(keyword) ? `label:"${keyword.replace(/"/g, '')}"` : `label:${keyword}`

/**
 * The entries to change: Nextcloud Mail's tags are the user's, the same for each of its accounts, so
 * once is enough there
 */
function toChange(accountId: string, entries: LabelEntry[]): LabelEntry[] {
  const nextcloud = sourceOf(accountId) === 'nextcloud'
  const seen = new Set<string>()
  return entries.filter((e) => {
    if (!nextcloud || isMsMail(e.account)) return true
    if (seen.has(e.keyword)) return false
    seen.add(e.keyword)
    return true
  })
}

const loadedAt = new Map<string, number>()
const quotaAt = new Map<string, number>()
/** The mail accounts last read for, for a server whose Mail isn't open */
const lastAccounts = new Map<string, MailAccountInfo[]>()
const accountsFor = (accountId: string): MailAccountInfo[] | undefined =>
  mailOf(accountId)?.accounts ?? lastAccounts.get(accountId)

/** Reads the labels of the server's mail accounts (again after a few minutes, or when asked) */
export async function loadLabels(
  accountId: string,
  force = false,
  accounts = accountsFor(accountId)
): Promise<void> {
  if (!accounts?.length) return
  lastAccounts.set(accountId, accounts)
  if (!force && Date.now() - (loadedAt.get(accountId) ?? 0) < 5 * 60_000) return
  loadedAt.set(accountId, Date.now())
  listenForProgress()
  const backend = backendOf(accountId)
  const read: Record<string, MailLabelSet> = {}
  await Promise.all(
    accounts.map(async (a) => {
      try {
        const set = await backend.labels?.(a.id)
        if (set) read[a.id] = set
      } catch {
        // As they were
      }
    })
  )
  useMailLabels.setState((s) => ({ sets: { ...s.sets, [accountId]: { ...s.sets[accountId], ...read } } }))
}

/** Reads how full each mailbox is (again after a while, or when asked) */
export async function loadQuotas(
  accountId: string,
  force = false,
  accounts = accountsFor(accountId)
): Promise<void> {
  if (!accounts?.length) return
  lastAccounts.set(accountId, accounts)
  if (!force && Date.now() - (quotaAt.get(accountId) ?? 0) < 15 * 60_000) return
  quotaAt.set(accountId, Date.now())
  const backend = backendOf(accountId)
  const read: Record<string, { used: number; limit: number } | null> = {}
  await Promise.all(
    accounts.map(async (a) => {
      read[a.id] = backend.quota ? await backend.quota(a.id).catch(() => null) : null
    })
  )
  useMailLabels.setState((s) => ({
    quotas: { ...s.quotas, [accountId]: { ...s.quotas[accountId], ...read } }
  }))
}

let listening = false
function listenForProgress(): void {
  if (listening) return
  listening = true
  window.hubbub.mail.onLabelProgress((p) => {
    if (useMailLabels.getState().progress?.job === p.job) setLabelProgress(p)
  })
}

/** Shows the colour at once in the list (the server's answer follows when they're read again) */
function showColor(accountId: string, entries: LabelEntry[], color: string): void {
  useMailLabels.setState((s) => {
    const sets = { ...s.sets[accountId] }
    for (const e of entries) {
      const set = sets[e.account]
      if (!set) continue
      sets[e.account] = {
        ...set,
        labels: set.labels.map((l) => (l.keyword === e.keyword ? { ...l, color } : l))
      }
    }
    return { sets: { ...s.sets, [accountId]: sets } }
  })
}

/** Gives a label (on all its accounts) a colour */
export async function setLabelColor(accountId: string, row: LabelRow, color: string): Promise<void> {
  showColor(accountId, row.entries, color)
  const backend = backendOf(accountId)
  try {
    for (const e of toChange(accountId, row.entries))
      await backend.setLabelColor?.(e.account, e.keyword, color)
  } catch (err) {
    showToast(t('notices:mailLabels.colorFailed', { name: row.name, error: errorText(err) }), 'error')
  }
  await loadLabels(accountId, true)
}

/** Makes a label on the server's mail accounts (or the ones given) */
export async function createLabel(accountId: string, name: string, accounts?: string[]): Promise<boolean> {
  const clean = name.trim()
  if (!clean) return false
  const backend = backendOf(accountId)
  const all = (accounts ?? accountsFor(accountId)?.map((a) => a.id) ?? []).map((account) => ({
    account,
    keyword: clean,
    name: clean,
    color: ''
  }))
  const color = defaultLabelColor(clean)
  try {
    for (const e of toChange(accountId, all)) await backend.createLabel?.(e.account, clean, color)
  } catch (err) {
    showToast(t('notices:mailLabels.createFailed', { name: clean, error: errorText(err) }), 'error')
    return false
  }
  await loadLabels(accountId, true)
  return true
}

let jobs = 0

/** Renames a label on all its accounts, its messages too; the search for it follows */
export async function renameLabel(accountId: string, row: LabelRow, name: string): Promise<boolean> {
  const clean = name.trim()
  if (!clean || clean === row.name) return true
  const job = `rename-${++jobs}`
  setLabelProgress({ job, done: 0, total: 0 })
  const backend = backendOf(accountId)
  const query = mailOf(accountId)?.query ?? ''
  let now: string | undefined
  try {
    for (const e of toChange(accountId, row.entries)) {
      const to = await backend.renameLabel?.(e.account, e.keyword, clean, row.color, job)
      if (query === labelQuery(e.keyword)) now = to
    }
  } catch (err) {
    showToast(t('notices:mailLabels.renameFailed', { name: row.name, error: errorText(err) }), 'error')
    return false
  } finally {
    setLabelProgress(null)
    await loadLabels(accountId, true)
  }
  showToast(t('notices:mailLabels.renamed', { from: row.name, to: clean }))
  if (now) await searchMail(accountId, labelQuery(now))
  else await refreshMail(accountId)
  return true
}

/** Takes a label away on all its accounts, from its messages too */
export async function deleteLabel(accountId: string, row: LabelRow): Promise<boolean> {
  const job = `delete-${++jobs}`
  setLabelProgress({ job, done: 0, total: 0 })
  const backend = backendOf(accountId)
  const query = mailOf(accountId)?.query ?? ''
  try {
    for (const e of toChange(accountId, row.entries)) await backend.deleteLabel?.(e.account, e.keyword, job)
  } catch (err) {
    showToast(t('notices:mailLabels.deleteFailed', { name: row.name, error: errorText(err) }), 'error')
    return false
  } finally {
    setLabelProgress(null)
    await loadLabels(accountId, true)
  }
  showToast(t('notices:mailLabels.deleted', { name: row.name }))
  if (row.entries.some((e) => query === labelQuery(e.keyword))) await searchMail(accountId, '')
  else await refreshMail(accountId)
  return true
}

/** How many messages have a label on all its accounts; null when a server can't say */
export async function countLabel(accountId: string, row: LabelRow): Promise<number | null> {
  if (row.count !== undefined) return row.count
  const backend = backendOf(accountId)
  let n = 0
  for (const e of toChange(accountId, row.entries)) {
    const c = await backend.labelCount?.(e.account, e.keyword).catch(() => null)
    if (typeof c !== 'number') return null
    n += c
  }
  return n
}

/** Marks every message with a label read */
export async function markLabelRead(accountId: string, row: LabelRow): Promise<void> {
  const backend = backendOf(accountId)
  try {
    for (const e of toChange(accountId, row.entries)) await backend.labelRead?.(e.account, e.keyword)
  } catch (err) {
    showToast(t('notices:mailLabels.readFailed', { name: row.name, error: errorText(err) }), 'error')
  }
  await refreshMail(accountId)
}

/** Shows the mail with a label (in the folder shown), or the folder again */
export function showLabel(accountId: string, row: LabelRow): void {
  const m = mailOf(accountId)
  const account = m?.place?.kind === 'folder' ? m.place.account : undefined
  const q = labelQuery(keywordIn(row, account))
  void searchMail(accountId, m?.query === q ? '' : q)
}

/** Asks for a new label's name, and makes it */
export function askNewLabel(accountId: string): void {
  setApp({
    modal: {
      type: 'ask-name',
      title: t('notices:mailLabels.newTitle'),
      placeholder: t('notices:mailLabels.name'),
      confirmLabel: t('notices:mailLabels.create'),
      onSubmit: (name) => createLabel(accountId, name)
    }
  })
}

/** Asks for a label's new name, and renames it */
export function askRenameLabel(accountId: string, row: LabelRow): void {
  setApp({
    modal: {
      type: 'ask-name',
      title: t('notices:mailLabels.renameTitle', { name: row.name }),
      placeholder: t('notices:mailLabels.name'),
      confirmLabel: t('notices:mailLabels.rename'),
      initial: row.name,
      onSubmit: async (name) => {
        if (!name.trim()) return false
        void renameLabel(accountId, row, name)
      }
    }
  })
}

/** What taking a label away will do, for asking first */
export function deleteQuestion(row: LabelRow, count: number | null): string {
  return count === null
    ? t('notices:mailLabels.deleteBodyUnknown', { name: row.name })
    : t('notices:mailLabels.deleteBody', { name: row.name, count })
}

/** Asks first (saying how many messages lose it), then takes a label away */
export async function askDeleteLabel(accountId: string, row: LabelRow): Promise<void> {
  const count = await countLabel(accountId, row)
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:mailLabels.deleteTitle', { name: row.name }),
      body: deleteQuestion(row, count),
      confirmLabel: t('notices:mailLabels.delete'),
      danger: true,
      onConfirm: () => void deleteLabel(accountId, row)
    }
  })
}

/** Rows by name (for a label made elsewhere and seen first on a message) */
export const rowByName = (rows: LabelRow[], name: string): LabelRow | undefined =>
  rows.find((r) => r.key === labelKey(name))
