import { randomUUID } from 'node:crypto'
import { net, type BrowserWindow } from 'electron'
import type { OutgoingMail, ScheduledMail } from '@shared/mail'
import { getImapSettings } from './imap'
import { ensureFolder, folderFor, imapEnvelopes, imapFind, imapMove, imapSetFlags } from './mail-imap'
import { onSendProgress, sendMail, sentAlready, settle } from './mail-send'
import { retryDelay, SendError, sendFailure } from './mail-send-errors'
import { showNotification } from './notify'
import { setTaskProgress } from './task-progress'
import { readJson, writeJson } from './storage'
import { mt } from './i18n'

// Mail for later, for mail server accounts (Nextcloud Mail does both on the server): messages to send at
// a time, and snoozed messages that come back to their folder at a time. Both are kept on this computer
// and happen while Hubbub runs (or when it starts again after the time).
//
// A message whose server can't be reached at its time (the computer just woke up, the network is away)
// is tried again by itself, soon at first and then every quarter of an hour, and says so in Scheduled.
// One the server refuses stops there with the reason, and a notification says so: it waits for the user.

const SCHEDULED = 'mail-scheduled.json'
const SNOOZED = 'mail-snoozed.json'

interface StoredScheduled extends ScheduledMail {
  /** The message, with its attachments as data */
  mail: Omit<OutgoingMail, 'attachments'> & {
    attachments: { kind: 'file'; name: string; type: string; data: string }[]
  }
  /** Tries that couldn't reach the server, since it last could */
  attempts?: number
  /** The user was told that it's late */
  told?: boolean
  /** Being handed to the server since then (ms): still there after a restart, Hubbub quit in the middle */
  sending?: number
}

/** After this long past its time, the user is told once that a message still waits for the server */
const LATE_MS = 60 * 60_000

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
  if (!getImapSettings(accountId)?.smtp) throw new Error(mt('polish2.mail.sendingNotSetUp'))
  const settled = await settle(accountId, mail)
  // Its Message-ID from now on: every try sends the same message, and it can be looked for in Sent
  const domain = settled.from.email.split('@')[1] || 'hubbub.local'
  if (!settled.messageId) settled.messageId = `<${randomUUID()}@${domain}>`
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
    .map(({ mail: _, attempts: _a, told: _t, sending: _s, ...rest }) => rest)
    .sort((a, b) => a.sendAt - b.sendAt)
}

const outgoing = (s: StoredScheduled): OutgoingMail => ({
  ...s.mail,
  attachments: s.mail.attachments.map((a) => ({ ...a, data: new Uint8Array(Buffer.from(a.data, 'base64')) }))
})

/** The ones being handed to the server right now: none is sent twice, or taken back meanwhile */
const inFlight = new Set<string>()

async function sendOne(s: StoredScheduled): Promise<void> {
  if (inFlight.has(s.id)) throw new Error(mt('polish2.mail.beingSent'))
  inFlight.add(s.id)
  try {
    // Hubbub quit while it was being handed over last time: it may have gone out then
    if (s.sending) {
      update(s.id, (x) => ({ ...x, sending: undefined }))
      if (!(await sentAlready(s.accountId, s.mail.messageId)))
        throw new SendError(
          mt('polish2.mail.quitWhileSending', { maybeSent: mt('polish2.mail.maybeSent') }),
          'maybe-sent'
        )
    } else {
      update(s.id, (x) => ({ ...x, sending: Date.now() }))
      try {
        await sendMail(s.accountId, outgoing(s))
      } catch (err) {
        // Lost just as it was handed over: in Sent means it went out
        if (sendFailure(err) !== 'maybe-sent' || !(await sentAlready(s.accountId, s.mail.messageId)))
          throw err
      }
    }
    writeJson(
      SCHEDULED,
      loadScheduled().filter((x) => x.id !== s.id)
    )
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    // Nothing was handed over (the server couldn't be reached, or says "later"): tried again by itself
    const again = sendFailure(err) === 'not-sent'
    const attempts = (s.attempts ?? 0) + 1
    const late = again && !s.told && Date.now() - s.sendAt >= LATE_MS
    update(s.id, (x) =>
      again
        ? {
            ...x,
            error: undefined,
            sending: undefined,
            waiting: why,
            attempts,
            retryAt: Date.now() + retryDelay(attempts),
            ...(late ? { told: true } : {})
          }
        : {
            ...x,
            error: why,
            sending: undefined,
            waiting: undefined,
            retryAt: undefined,
            attempts: undefined
          }
    )
    if (!again) tell(s, `“${s.subject || 'No subject'}” couldn’t be sent`, `${why}. It waits in Scheduled.`)
    else if (late)
      tell(
        s,
        `“${s.subject || 'No subject'}” hasn’t been sent yet`,
        `${why}. Hubbub keeps trying; it’s in Scheduled.`
      )
    throw err
  } finally {
    inFlight.delete(s.id)
    changed(s.accountId)
  }
}

const update = (id: string, fn: (s: StoredScheduled) => StoredScheduled): void =>
  writeJson(
    SCHEDULED,
    loadScheduled().map((x) => (x.id === id ? fn(x) : x))
  )

/** A notification about a message that waits; the window shows Scheduled when it's told the list changed */
function tell(s: StoredScheduled, title: string, body: string): void {
  void showNotification(
    `mail-later-${s.id}`,
    { title, body, tag: `mail-later-${s.id}`, kind: mt('notify.scheduledMail') },
    getWindow
  ).catch(() => undefined)
}

/** Sends one now, or takes it back (to edit) */
export async function scheduledAction(id: string, action: 'send' | 'cancel'): Promise<OutgoingMail | null> {
  const s = loadScheduled().find((x) => x.id === id)
  if (!s) throw new Error(mt('polish2.mail.notWaiting'))
  if (action === 'send') {
    await sendOne(s)
    return null
  }
  // Too late to take back: it would go out and come back to be written on as well
  if (inFlight.has(id)) throw new Error(mt('polish2.mail.beingSent'))
  writeJson(
    SCHEDULED,
    loadScheduled().filter((x) => x.id !== id)
  )
  changed(s.accountId)
  return outgoing(s)
}

export async function sendDue(): Promise<void> {
  // Without a network there's nothing to try: they go as soon as there is one
  if (!net.isOnline()) return
  // Ones the server refused wait for the user (send now, or take back); ones it couldn't be reached
  // for wait for their next try
  const now = Date.now()
  // Stopped before Hubbub tried again by itself, only because the server couldn't be reached: they go on
  const stuck = loadScheduled().filter((x) => x.error && sendFailure(x.error) === 'not-sent')
  for (const x of stuck) update(x.id, (y) => ({ ...y, error: undefined, waiting: x.error }))
  const due = (x: StoredScheduled): boolean => x.sendAt <= now && !x.error && (x.retryAt ?? 0) <= now
  for (const { id } of loadScheduled().filter(due)) {
    // Sent by hand meanwhile ("Send now"), or taken back: as it is now, not as it was when the round began
    // (a try by hand that failed meanwhile leaves it stopped, or waiting for its next try)
    const s = loadScheduled().find((x) => x.id === id)
    if (!s || inFlight.has(id) || !due(s)) continue
    await sendOne(s).catch((err) => console.warn('[mail] scheduled', err))
  }
}

/** An added mail account removed: its messages to send later and its snoozes are forgotten */
export function forgetLaterOf(accountId: string): void {
  const scheduled = loadScheduled()
  if (scheduled.some((s) => s.accountId === accountId))
    writeJson(
      SCHEDULED,
      scheduled.filter((s) => s.accountId !== accountId)
    )
  const snoozed = loadSnoozed()
  if (snoozed.some((s) => s.accountId === accountId))
    writeJson(
      SNOOZED,
      snoozed.filter((s) => s.accountId !== accountId)
    )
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
  if (target === folder) throw new Error(mt('polish2.mail.snoozedAlready'))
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
