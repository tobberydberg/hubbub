import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { OutgoingMail, ScheduledMail } from '@shared/mail'
import { getImapSettings } from './imap'
import { ensureFolder, folderFor, imapEnvelopes, imapFind, imapMove, imapSetFlags } from './mail-imap'
import { onSendProgress, sendMail, settle } from './mail-send'
import { setTaskProgress } from './task-progress'
import { readJson, writeJson } from './storage'

// Mail for later, for mail server accounts (Nextcloud Mail does both on the server): messages to send at
// a time, and snoozed messages that come back to their folder at a time. Both are kept on this computer
// and happen while Hubbub runs (or when it starts again after the time).

const SCHEDULED = 'mail-scheduled.json'
const SNOOZED = 'mail-snoozed.json'

interface StoredScheduled extends ScheduledMail {
  /** The message, with its attachments as data */
  mail: Omit<OutgoingMail, 'attachments'> & {
    attachments: { kind: 'file'; name: string; type: string; data: string }[]
  }
}

interface Snoozed {
  accountId: string
  messageId: string
  /** The folder it came from, and goes back to */
  folder: string
  until: number
}

let getWindow: () => BrowserWindow | null = () => null
let timer: ReturnType<typeof setInterval> | null = null

const changed = (accountId: string): void => getWindow()?.webContents.send('mail:changed', accountId)

export function startMailLater(window: () => BrowserWindow | null): void {
  getWindow = window
  // Sending's progress to the composer, and the Dock or taskbar
  let last = 0
  onSendProgress((sent, total) => {
    const now = Date.now()
    if (sent < total && now - last < 150) return
    last = now
    getWindow()?.webContents.send('mail:sendProgress', { sent, total })
    setTaskProgress('mail-send', sent < total ? sent : null, total)
  })
  if (timer) return
  timer = setInterval(() => void tick(), 30_000)
  setTimeout(() => void tick(), 10_000)
}

let ticking = false
async function tick(): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    await sendDue()
    await wakeDue()
  } finally {
    ticking = false
  }
}

const loadScheduled = (): StoredScheduled[] => readJson<StoredScheduled[]>(SCHEDULED, [])

export async function schedule(accountId: string, mail: OutgoingMail, sendAt: number): Promise<void> {
  if (!getImapSettings(accountId)?.smtp) throw new Error('Sending mail isn’t set up')
  const settled = await settle(accountId, mail)
  const stored: StoredScheduled = {
    id: randomUUID(),
    accountId,
    sendAt,
    subject: mail.subject,
    to: [...mail.to, ...mail.cc, ...mail.bcc],
    mail: {
      ...settled,
      attachments: settled.attachments.map((a) =>
        a.kind === 'file'
          ? {
              kind: 'file' as const,
              name: a.name,
              type: a.type,
              data: Buffer.from(a.data).toString('base64')
            }
          : (() => {
              throw new Error('Attachment not settled')
            })()
      )
    }
  }
  writeJson(SCHEDULED, [...loadScheduled(), stored])
}

export function scheduledOf(accountId: string): ScheduledMail[] {
  return loadScheduled()
    .filter((s) => s.accountId === accountId)
    .map(({ mail: _, ...rest }) => rest)
    .sort((a, b) => a.sendAt - b.sendAt)
}

const outgoing = (s: StoredScheduled): OutgoingMail => ({
  ...s.mail,
  attachments: s.mail.attachments.map((a) => ({ ...a, data: new Uint8Array(Buffer.from(a.data, 'base64')) }))
})

/** The ones being handed to the server right now: none is sent twice, or taken back meanwhile */
const inFlight = new Set<string>()

const BEING_SENT = 'It’s being sent right now'

async function sendOne(s: StoredScheduled): Promise<void> {
  if (inFlight.has(s.id)) throw new Error(BEING_SENT)
  inFlight.add(s.id)
  try {
    await sendMail(s.accountId, outgoing(s))
    writeJson(
      SCHEDULED,
      loadScheduled().filter((x) => x.id !== s.id)
    )
  } catch (err) {
    writeJson(
      SCHEDULED,
      loadScheduled().map((x) =>
        x.id === s.id ? { ...x, error: err instanceof Error ? err.message : String(err) } : x
      )
    )
    throw err
  } finally {
    inFlight.delete(s.id)
    changed(s.accountId)
  }
}

/** Sends one now, or takes it back (to edit) */
export async function scheduledAction(id: string, action: 'send' | 'cancel'): Promise<OutgoingMail | null> {
  const s = loadScheduled().find((x) => x.id === id)
  if (!s) throw new Error('The message isn’t waiting any more')
  if (action === 'send') {
    await sendOne(s)
    return null
  }
  // Too late to take back: it would go out and come back to be written on as well
  if (inFlight.has(id)) throw new Error(BEING_SENT)
  writeJson(
    SCHEDULED,
    loadScheduled().filter((x) => x.id !== id)
  )
  changed(s.accountId)
  return outgoing(s)
}

async function sendDue(): Promise<void> {
  // Ones that failed wait for the user (send now, or take back)
  for (const s of loadScheduled().filter((x) => x.sendAt <= Date.now() && !x.error)) {
    // Sent by hand meanwhile ("Send now"), or taken back
    if (inFlight.has(s.id) || !loadScheduled().some((x) => x.id === s.id)) continue
    await sendOne(s).catch((err) => console.warn('[mail] scheduled', err))
  }
}

// Snoozing

const loadSnoozed = (): Snoozed[] => readJson<Snoozed[]>(SNOOZED, [])

export async function snooze(
  accountId: string,
  folder: string,
  uids: number[],
  until: number
): Promise<void> {
  const envelopes = await imapEnvelopes(accountId, folder, uids)
  const target = await ensureFolder(accountId, 'snoozed', 'Snoozed')
  if (target === folder) throw new Error('These are snoozed already')
  await imapMove(accountId, folder, uids, target)
  const list = loadSnoozed()
  for (const e of envelopes) {
    if (!e.messageId) continue
    const at = list.findIndex((s) => s.accountId === accountId && s.messageId === e.messageId)
    const entry = { accountId, messageId: e.messageId, folder, until }
    if (at >= 0) list[at] = entry
    else list.push(entry)
  }
  writeJson(SNOOZED, list)
}

/** When each message in Snoozed comes back, by its UID there */
export async function snoozedOf(accountId: string): Promise<Record<number, number>> {
  const box = await folderFor(accountId, 'snoozed')
  const list = loadSnoozed().filter((s) => s.accountId === accountId)
  if (!box || !list.length) return {}
  const out: Record<number, number> = {}
  for (const e of await imapEnvelopesAll(accountId, box.path)) {
    const s = list.find((x) => x.messageId === e.messageId)
    if (s) out[e.uid] = s.until
  }
  return out
}

async function imapEnvelopesAll(accountId: string, folder: string) {
  const ids = loadSnoozed()
    .filter((s) => s.accountId === accountId)
    .map((s) => s.messageId)
  const uids = await imapFind(accountId, folder, ids)
  return uids.length ? imapEnvelopes(accountId, folder, uids) : []
}

/** Brings snoozed messages back to where they were, unread */
async function wake(accountId: string, entries: Snoozed[]): Promise<void> {
  const box = await folderFor(accountId, 'snoozed')
  if (!box) return
  const byFolder = new Map<string, string[]>()
  for (const e of entries) byFolder.set(e.folder, [...(byFolder.get(e.folder) ?? []), e.messageId])
  for (const [folder, ids] of byFolder) {
    const uids = await imapFind(accountId, box.path, ids)
    if (uids.length) {
      const moved = await imapMove(accountId, box.path, uids, folder)
      const back = Object.values(moved)
      if (back.length) await imapSetFlags(accountId, folder, back, { remove: ['\\Seen'] })
    }
  }
  const done = new Set(entries.map((e) => `${e.accountId}/${e.messageId}`))
  writeJson(
    SNOOZED,
    loadSnoozed().filter((s) => !done.has(`${s.accountId}/${s.messageId}`))
  )
  changed(accountId)
}

export async function unsnooze(accountId: string, uids: number[]): Promise<void> {
  const box = await folderFor(accountId, 'snoozed')
  if (!box) return
  const envelopes = await imapEnvelopes(accountId, box.path, uids)
  const ids = new Set(envelopes.map((e) => e.messageId))
  const known = loadSnoozed().filter((s) => s.accountId === accountId && ids.has(s.messageId))
  // Ones snoozed elsewhere (or before) go to the inbox
  const inbox = (await folderFor(accountId, 'inbox'))?.path ?? 'INBOX'
  const unknown = envelopes
    .filter((e) => e.messageId && !known.some((k) => k.messageId === e.messageId))
    .map((e) => ({ accountId, messageId: e.messageId as string, folder: inbox, until: 0 }))
  await wake(accountId, [...known, ...unknown])
}

async function wakeDue(): Promise<void> {
  const due = loadSnoozed().filter((s) => s.until <= Date.now())
  const accounts = [...new Set(due.map((s) => s.accountId))]
  for (const accountId of accounts) {
    if (!getImapSettings(accountId)) {
      // The account's mail server is gone: forget its snoozes
      writeJson(
        SNOOZED,
        loadSnoozed().filter((s) => s.accountId !== accountId)
      )
      continue
    }
    await wake(
      accountId,
      due.filter((s) => s.accountId === accountId)
    ).catch((err) => console.warn('[mail] snooze', err))
  }
}
