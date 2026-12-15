import { BrowserWindow } from 'electron'
import type { ImapFlow } from 'imapflow'
import type { MailLabelProgress, MailQuota, NcMailTag } from '@shared/mail'
import { getCredentials } from './accounts'
import { accountSession, authHeaders, buildUrl } from './http'
import { imapFolders, inFolder, run } from './mail-imap'
import { labelsOf } from './mail-preview'

// Labels on your own mail server (IMAP keywords): which are in use, in which folders and on how many
// messages; their colours, kept on the server where it can keep them (METADATA, RFC 5464: a private entry
// of yours, which other mail programs leave alone); renaming one (re-flagging every message that has it)
// and taking one away. And how full the mailbox is (QUOTA). Besides, Nextcloud Mail's list of tags, which
// its API doesn't give: read from its page.

/** Where Hubbub keeps the colours of your labels on the server */
export const LABELS_ENTRY = '/private/vendor/hubbub/labels'

/** The folders looked through at most (a mailbox with more: its first ones) */
const MAX_FOLDERS = 80
/** Messages read for their flags in a folder whose server doesn't list the keywords used in it */
const FLAG_SAMPLE = 500
/** Messages re-flagged in one go */
const BATCH = 200

/** The colours kept on the server: a small JSON object of colours by keyword */
export function parseLabelColors(value: unknown): Record<string, string> {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : typeof value === 'string' ? value : ''
  if (!text) return {}
  try {
    const data = JSON.parse(text) as { colors?: unknown }
    const colors = data && typeof data === 'object' ? data.colors : null
    if (!colors || typeof colors !== 'object') return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(colors as Record<string, unknown>))
      if (k && k.length <= 200 && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase()
    return out
  } catch {
    return {}
  }
}

export const labelColorsValue = (colors: Record<string, string>): string => JSON.stringify({ v: 1, colors })

/** The colours with some set and some taken away */
export function changedColors(
  colors: Record<string, string>,
  change: { set?: Record<string, string>; remove?: string[] }
): Record<string, string> {
  const out = { ...colors }
  for (const k of change.remove ?? []) delete out[k]
  for (const [k, v] of Object.entries(change.set ?? {}))
    if (k && /^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase()
  return out
}

/** The value in a METADATA answer (`* METADATA "" (entry value)`): a string, a literal or NIL */
export function metadataValue(attributes: unknown): unknown {
  const list = Array.isArray(attributes) ? attributes[1] : null
  if (!Array.isArray(list)) return null
  const value = list[1] as { value?: unknown } | null | undefined
  return value && typeof value === 'object' ? (value.value ?? null) : null
}

/** imapflow's way to send a command it has no method for (GETMETADATA, SETMETADATA) */
type Exec = (
  command: string,
  attributes: unknown[],
  options?: { untagged?: Record<string, (u: { attributes?: unknown }) => Promise<void>> }
) => Promise<{ next: () => void }>
const exec = (c: ImapFlow): Exec => (c as unknown as { exec: Exec }).exec.bind(c)

export const hasMetadata = (c: ImapFlow): boolean =>
  c.capabilities.has('METADATA') || c.capabilities.has('METADATA-SERVER')

async function readColors(c: ImapFlow): Promise<Record<string, string>> {
  let value: unknown = null
  const r = await exec(c)(
    'GETMETADATA',
    [
      { type: 'STRING', value: '' },
      { type: 'ATOM', value: LABELS_ENTRY }
    ],
    {
      untagged: {
        METADATA: async (u) => {
          value = metadataValue(u.attributes)
        }
      }
    }
  )
  r.next()
  return parseLabelColors(value)
}

async function writeColors(c: ImapFlow, colors: Record<string, string>): Promise<void> {
  const r = await exec(c)('SETMETADATA', [
    { type: 'STRING', value: '' },
    [
      { type: 'ATOM', value: LABELS_ENTRY },
      // A literal: JSON has quotes, and names may be in any language
      Object.keys(colors).length
        ? { type: 'LITERAL', value: Buffer.from(labelColorsValue(colors)) }
        : { type: 'ATOM', value: 'NIL' }
    ]
  ])
  r.next()
}

/** The folders to look through: yours (not others' shared with you) that can hold mail */
async function ownFolders(accountId: string): Promise<string[]> {
  return (await imapFolders(accountId))
    .filter((f) => f.selectable && !f.shared)
    .slice(0, MAX_FOLDERS)
    .map((f) => f.path)
}

/** The keywords used in a folder: as the server lists them, else from its newest messages' flags */
async function keywordsHere(c: ImapFlow): Promise<string[]> {
  const box = c.mailbox
  if (!box || typeof box !== 'object' || !box.exists) return []
  const listed = labelsOf(box.flags ?? [])
  if (listed.length) return listed
  const found = new Set<string>()
  const from = Math.max(1, box.exists - FLAG_SAMPLE + 1)
  for await (const m of c.fetch(`${from}:*`, { flags: true }))
    for (const k of labelsOf(m.flags ?? [])) found.add(k)
  return [...found]
}

export interface ImapLabelScan {
  /** Keywords on at least one message, with how many have each */
  labels: { keyword: string; count: number }[]
  /** The colours kept on the server; null when it can't keep them */
  colors: Record<string, string> | null
}

/** The labels on the account's messages, with counts, and their colours on the server */
export async function imapLabels(accountId: string): Promise<ImapLabelScan> {
  const counts = new Map<string, number>()
  for (const path of await ownFolders(accountId)) {
    await inFolder(
      accountId,
      path,
      async (c) => {
        for (const keyword of await keywordsHere(c)) {
          const uids = (await c.search({ keyword }, { uid: true })) || []
          counts.set(keyword, (counts.get(keyword) ?? 0) + uids.length)
        }
      },
      true
    ).catch(() => undefined)
  }
  const colors = await run(accountId, async (c) => (hasMetadata(c) ? readColors(c) : null)).catch(() => null)
  return {
    // A keyword the server still lists but no message has any more is left out (a label taken away)
    labels: [...counts].filter(([, n]) => n > 0).map(([keyword, count]) => ({ keyword, count })),
    colors
  }
}

/** Changes the colours kept on the server; false when it can't keep them (then they're kept here) */
export function imapSetLabelColors(
  accountId: string,
  change: { set?: Record<string, string>; remove?: string[] }
): Promise<boolean> {
  return run(accountId, async (c) => {
    if (!hasMetadata(c)) return false
    const now = await readColors(c)
    const next = changedColors(now, change)
    if (JSON.stringify(next) !== JSON.stringify(now)) await writeColors(c, next)
    return true
  })
}

/** The messages with a keyword, by folder */
async function withKeyword(
  accountId: string,
  keyword: string,
  unread = false
): Promise<[string, number[]][]> {
  const out: [string, number[]][] = []
  for (const path of await ownFolders(accountId)) {
    const uids = await inFolder(
      accountId,
      path,
      async (c) => (await c.search({ keyword, ...(unread ? { seen: false } : {}) }, { uid: true })) || [],
      true
    ).catch(() => [] as number[])
    if (uids.length) out.push([path, uids])
  }
  return out
}

/** How many messages have a label, in all folders */
export async function imapLabelCount(accountId: string, keyword: string): Promise<number> {
  return (await withKeyword(accountId, keyword)).reduce((n, [, uids]) => n + uids.length, 0)
}

const tellProgress = (p: MailLabelProgress): void => {
  for (const w of BrowserWindow.getAllWindows())
    if (!w.isDestroyed()) w.webContents.send('mail:labelProgress', p)
}

/**
 * Gives every message with a label another one instead (`to`), or (null) takes it away: in turns of a
 * few hundred, telling how far it is. How many messages it changed.
 */
export async function imapRelabel(
  accountId: string,
  from: string,
  to: string | null,
  job: string
): Promise<number> {
  const found = await withKeyword(accountId, from)
  const total = found.reduce((n, [, uids]) => n + uids.length, 0)
  let done = 0
  tellProgress({ job, done, total })
  for (const [path, uids] of found) {
    for (let i = 0; i < uids.length; i += BATCH) {
      const part = uids.slice(i, i + BATCH).join(',')
      await inFolder(accountId, path, async (c) => {
        if (to) await c.messageFlagsAdd(part, [to], { uid: true })
        await c.messageFlagsRemove(part, [from], { uid: true })
      })
      done += Math.min(BATCH, uids.length - i)
      tellProgress({ job, done, total })
    }
  }
  return total
}

/** Marks every unread message with a label read, in all folders */
export async function imapLabelRead(accountId: string, keyword: string): Promise<number> {
  let n = 0
  for (const [path, uids] of await withKeyword(accountId, keyword, true)) {
    for (let i = 0; i < uids.length; i += BATCH)
      await inFolder(accountId, path, (c) =>
        c.messageFlagsAdd(uids.slice(i, i + BATCH).join(','), ['\\Seen'], { uid: true })
      )
    n += uids.length
  }
  return n
}

/** How full the mailbox is (the quota of the inbox), when the server says */
export function imapQuota(accountId: string): Promise<MailQuota | null> {
  return run(accountId, async (c) => {
    const q = await c.getQuota('INBOX')
    const storage = q ? q.storage : undefined
    return storage && storage.limit ? { used: storage.usage ?? 0, limit: storage.limit } : null
  })
}

/** A value Nextcloud gives its page to start with (`initial-state-<app>-<key>`, base64 JSON) */
export function initialState(html: string, app: string, key: string): unknown {
  const value = new RegExp(`id="initial-state-${app}-${key}"\\s+value="([A-Za-z0-9+/=]*)"`).exec(html)?.[1]
  if (!value) return undefined
  try {
    return JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
  } catch {
    return undefined
  }
}

/** Nextcloud Mail's tags as its page has them (its API has no list); null when there is no such page */
export function tagsOfPage(html: string): NcMailTag[] | null {
  const tags = initialState(html, 'mail', 'tags')
  if (!Array.isArray(tags)) return null
  return tags
    .filter(
      (t): t is { id: number; imapLabel: string; displayName?: unknown; color?: unknown } =>
        !!t && typeof t === 'object' && typeof t.id === 'number' && typeof t.imapLabel === 'string'
    )
    .map((t) => ({
      id: t.id,
      imapLabel: t.imapLabel,
      displayName: typeof t.displayName === 'string' ? t.displayName : t.imapLabel,
      ...(typeof t.color === 'string' ? { color: t.color } : {})
    }))
}

/** The user's tags in Nextcloud Mail, from its page */
export async function ncMailTags(accountId: string): Promise<NcMailTag[] | null> {
  const creds = getCredentials(accountId)
  const res = await accountSession(accountId).fetch(buildUrl(creds.serverUrl, '/index.php/apps/mail/'), {
    headers: { ...authHeaders(creds), Accept: 'text/html' },
    signal: AbortSignal.timeout(30_000)
  })
  if (!res.ok) return null
  return tagsOfPage(await res.text())
}
