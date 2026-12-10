import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MailSummary } from '@shared/mail'
import type { MailBackendKind, Sending } from '@renderer/api/mail'
import { checkSent, SEND_KIND, type OutboxData } from '@renderer/lib/mail-outbox'
import { listKey } from '@renderer/lib/mail-offline'
import {
  fakeMail,
  fakeOffline,
  folder,
  MAIL_ACCOUNT,
  ME,
  memoryStorage,
  message,
  type FakeMail,
  type FakeOffline
} from './offline-test-kit'

// Mail changed offline (read, starred, moved, deleted) and mail sent offline (the Outbox): kept in order,
// also across a restart, and sent when the server can be reached. A mail server's message is looked up
// again by its Message-ID first, so a change never lands on another message that has its number now.
// A message in the Outbox is sent once: a try that may have reached the server is never tried again by
// itself.

const h = vi.hoisted(() => ({
  toasts: [] as string[],
  backends: {} as Record<string, unknown>
}))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string) => void h.toasts.push(text)
}))
vi.mock('@renderer/api/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/api/mail')>()),
  mailBackend: (_accountId: string, kind: string) => h.backends[kind]
}))
vi.mock('@renderer/api/mail-graph', () => ({
  withMicrosoftMail: (own: unknown) => own,
  isMsMail: () => false,
  msMailGone: () => false
}))
vi.mock('./microsoft', () => ({ msAccountsOf: () => [], msShown: () => false }))
vi.mock('./passphrase', () => ({ withPassphrases: (fn: () => unknown) => fn() }))

type Offline = typeof import('./offline')
type MailOffline = typeof import('./mail-offline')
type Outbox = typeof import('./mail-outbox')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let nc: FakeMail
let imap: FakeMail
let off: Offline
let mo: MailOffline
let outbox: Outbox
let app: App
let mailMain: {
  outboxKeep: ReturnType<typeof vi.fn>
  outboxSend: ReturnType<typeof vi.fn>
  outboxDrop: ReturnType<typeof vi.fn>
}

const INBOX = folder('INBOX', 'inbox')
const ARCHIVE = folder('Archive', 'archive')

async function boot(status: 'online' | 'offline' = 'online'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: { offline: store, mail: { ...mailMain, keepFiles: async () => undefined } }
  })
  off = await import('./offline')
  mo = await import('./mail-offline')
  outbox = await import('./mail-outbox')
  app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status, info: { userId: 'alice' }, rooms: {} } as never
  })
  // As sync/mail.ts does
  off.registerReplay('mail', (accountId, change) => mo.replayMail(accountId, change))
}

const pending = (): string[] => off.pendingChanges('acc').map((c) => c.label)
const problems = (): { label: string; text: string }[] => off.useOffline.getState().problems.acc ?? []

/** The mail server can't be reached: its next call fails for want of a connection */
function serverDown(b: FakeMail, ...calls: string[]): void {
  for (const c of calls)
    b.fail[c] = () => {
      throw new Error('The server refused the connection (ECONNREFUSED)')
    }
}
const serverUp = (b: FakeMail): void => void (b.fail = {})

/** The mail server has these messages under these numbers */
function onServer(b: FakeMail, folderId: string, ms: [string, string][]): void {
  b.server.set(folderId, new Map(ms))
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('crypto', {
    randomUUID: (() => {
      let n = 0
      return () => `uuid-${++n}`
    })()
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  nc = fakeMail('nextcloud')
  imap = fakeMail('imap')
  h.backends = { nextcloud: nc, imap }
  mailMain = {
    outboxKeep: vi.fn(async () => 1234),
    outboxSend: vi.fn(async () => undefined),
    outboxDrop: vi.fn(async () => undefined)
  }
  await boot()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('mail changed while the mail server can’t be reached', () => {
  it('is kept, shows in the kept folder list at once, and is sent once, in its own lane', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    store.disk.set(`acc|mail-list|${listKey('imap', INBOX)}`, { messages: [a], at: 1 })
    serverDown(imap, 'setFlags')
    await backend.setFlags([a], { seen: true })
    expect(pending()).toEqual(['Marked 1 message as read'])
    expect(off.pendingChanges('acc')[0].lane).toBe('mail-server')
    expect(mo.mailReachable('acc', 'imap')).toBe(false)
    // The kept list shows it read (also after a restart)
    const kept = store.peek('acc', 'mail-list', listKey('imap', INBOX)) as { messages: MailSummary[] }
    expect(kept.messages[0].seen).toBe(true)

    serverUp(imap)
    onServer(imap, 'INBOX', [[a.messageId!, '7']])
    imap.calls.length = 0
    // Even while Nextcloud itself can't be reached: a mail server doesn't follow it
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await off.replayPending('acc')
    expect(imap.calls).toEqual([`find INBOX ${a.messageId}`, 'flags INBOX/7 {"seen":true}'])
    expect(pending()).toEqual([])
    expect(mo.mailReachable('acc', 'imap')).toBe(true)
  })

  it('folds marking read and unread again into the last one', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'setFlags')
    await backend.setFlags([a], { seen: true })
    await backend.setFlags([a], { seen: false })
    expect(pending()).toEqual(['Marked 1 message as unread'])
  })

  it('sends a change made to messages moved offline before the move, where the server still has them', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'move', 'setFlags')
    await backend.move([a], ARCHIVE)
    await backend.setFlags([a], { flagged: true })
    expect(pending()).toEqual(['Starred 1 message', 'Moved 1 message to Archive'])

    serverUp(imap)
    onServer(imap, 'INBOX', [[a.messageId!, '7']])
    imap.calls.length = 0
    await off.replayPending('acc')
    expect(imap.calls.filter((c) => !c.startsWith('find'))).toEqual([
      'flags INBOX/7 {"flagged":true}',
      'move INBOX/7 to Archive'
    ])
  })

  it('sends nothing when messages moved offline are moved back before the connection is back', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'move')
    await backend.move([a], ARCHIVE)
    expect(pending()).toEqual(['Moved 1 message to Archive'])
    // As the Archive (kept) shows it now: moved there offline, still in the Inbox on the server
    await backend.move([{ ...a, folder: 'Archive', movedFrom: { folder: 'INBOX', id: '7' } }], INBOX)
    expect(pending()).toEqual([])
  })

  it('moves the message under its new number when the server renumbered the folder meanwhile', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'move')
    await backend.move([a], ARCHIVE)
    serverUp(imap)
    imap.calls.length = 0
    // Number 7 is another message now; ours is 12
    onServer(imap, 'INBOX', [[a.messageId!, '12']])
    await off.replayPending('acc')
    expect(imap.calls).toContain('move INBOX/12 to Archive')
    expect(imap.calls).not.toContain('move INBOX/7 to Archive')
  })

  it('is fine when the message is gone from the server meanwhile', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'remove')
    await backend.remove([a])
    serverUp(imap)
    imap.calls.length = 0
    onServer(imap, 'INBOX', [])
    await off.replayPending('acc')
    expect(imap.calls.some((c) => c.startsWith('remove'))).toBe(false)
    expect(pending()).toEqual([])
    expect(problems()).toEqual([])
  })

  it('is kept when the mail server didn’t accept the sign-in for now, and dropped when it refuses the change', async () => {
    const backend = mo.offlineMail('acc', 'nextcloud')
    const a = message('7')
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await backend.setFlags([a], { seen: true })
    expect(nc.calls).toEqual([])
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))

    nc.fail.setFlags = () => {
      throw new Error('The user name or password was not accepted')
    }
    await off.replayPending('acc')
    expect(pending()).toEqual(['Marked 1 message as read'])
    expect(problems()).toEqual([])

    nc.fail.setFlags = () => {
      throw new Error('Permission denied')
    }
    await off.replayPending('acc')
    expect(pending()).toEqual([])
    expect(problems()).toMatchObject([{ label: 'Marked 1 message as read', text: 'Permission denied' }])
  })

  it('sends Nextcloud Mail’s changes as they were made (it knows its messages by id)', async () => {
    const backend = mo.offlineMail('acc', 'nextcloud')
    const a = message('7')
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await backend.move([a], ARCHIVE)
    expect(off.pendingChanges('acc')[0].lane).toBeUndefined()
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    await off.replayPending('acc')
    expect(nc.calls).toEqual(['move INBOX/7 to Archive'])
  })

  it('is sent once after a restart', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    serverDown(imap, 'setFlags')
    await backend.setFlags([a], { seen: true })
    serverUp(imap)
    onServer(imap, 'INBOX', [[a.messageId!, '7']])
    imap.calls.length = 0

    await boot()
    await off.replayPending('acc')
    await boot()
    await off.replayPending('acc')
    expect(imap.calls.filter((c) => c.startsWith('flags'))).toEqual(['flags INBOX/7 {"seen":true}'])
  })
})

describe('reading mail without a connection', () => {
  it('shows the folder as kept, with the changes waiting, and marks it as such', async () => {
    const backend = mo.offlineMail('acc', 'imap')
    const a = message('7')
    const b = message('8')
    imap.list = async () => ({ messages: [b, a] })
    await backend.list(INBOX, undefined, null)
    expect(store.peek('acc', 'mail-list', listKey('imap', INBOX))).toMatchObject({
      messages: [{ id: '8' }, { id: '7' }]
    })

    serverDown(imap, 'list', 'move')
    await backend.move([a], ARCHIVE)
    const r = await backend.list(INBOX, undefined, null)
    expect(r.messages.map((m) => m.id)).toEqual(['8'])
    expect(off.useOffline.getState().cached.acc).toEqual(['mail'])
    // Later pages: none, it's all there
    expect((await backend.list(INBOX, 'page-2', null)).messages).toEqual([])
  })
})

describe('the Outbox', () => {
  const mail = (subject: string, more: Partial<Sending> = {}): Sending => ({
    account: MAIL_ACCOUNT,
    identity: ME,
    from: { email: ME.email, name: ME.name },
    to: [{ email: 'anna@example.test' }],
    cc: [],
    bcc: [],
    subject,
    text: 'Hello',
    attachments: [],
    messageId: `<${subject}@example.test>`,
    ...more
  })
  const sendChange = (): ReturnType<Offline['pendingChanges']>[number] =>
    off.pendingChanges('acc').find((c) => c.kind === SEND_KIND)!

  async function queue(kind: MailBackendKind, m: Sending, extra = {}): Promise<OutboxData> {
    if (kind === 'nextcloud') app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await outbox.putInOutbox('acc', kind, m, extra)
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    return sendChange().data as OutboxData
  }

  it('keeps a message sent offline, and sends it once when back, marking what it answers', async () => {
    const answers = message('3')
    const d = await queue('nextcloud', mail('Minutes'), { answers })
    expect(pending()).toEqual(['Send “Minutes” to anna@example.test'])
    expect(store.peek('acc', 'outbox', d.id)).toMatchObject({ subject: 'Minutes', text: 'Hello' })

    await off.replayPending('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(nc.calls).toEqual(['accounts', 'send Minutes', 'flags INBOX/3 {"answered":true}'])
    expect(pending()).toEqual([])
    expect(store.peek('acc', 'outbox', d.id)).toBeUndefined()

    await off.replayPending('acc')
    expect(nc.calls.filter((c) => c.startsWith('send'))).toHaveLength(1)
  })

  it('stays when nothing was handed over, and goes once the server can be reached', async () => {
    const d = await queue('nextcloud', mail('Minutes'))
    nc.fail.send = () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    }
    await off.replayPending('acc')
    expect(pending()).toHaveLength(1)
    expect(sendChange().error).toBeUndefined()

    nc.fail = {}
    await off.replayPending('acc')
    expect(nc.calls.filter((c) => c.startsWith('send'))).toEqual(['send Minutes', 'send Minutes'])
    expect(pending()).toEqual([])
    expect(store.peek('acc', 'outbox', d.id)).toBeUndefined()
  })

  it('is held, not tried again by itself, when the try got no answer (it may have gone out)', async () => {
    const d = await queue('nextcloud', mail('Minutes'))
    nc.fail.send = () => {
      throw new Error('net::ERR_TIMED_OUT')
    }
    await off.replayPending('acc')
    expect(sendChange().error).toBe(`net::ERR_TIMED_OUT: it may have been sent already. ${checkSent()}.`)
    // The message stays kept, to try again or take back
    expect(store.peek('acc', 'outbox', d.id)).toBeDefined()

    nc.fail = {}
    await off.replayPending('acc')
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    await off.replayPending('acc', true)
    expect(nc.calls.filter((c) => c.startsWith('send'))).toHaveLength(1)

    // Tried again by hand
    await off.retryChange('acc', sendChange().id)
    expect(nc.calls.filter((c) => c.startsWith('send'))).toHaveLength(2)
    expect(pending()).toEqual([])
  })

  it('is held with the reason when the server refuses it', async () => {
    await queue('nextcloud', mail('Minutes'))
    nc.fail.send = () => {
      throw new Error('Recipient address rejected')
    }
    await off.replayPending('acc')
    expect(sendChange().error).toBe('Recipient address rejected')
    expect(h.toasts).toContain('Send “Minutes” to anna@example.test: not done. Recipient address rejected')
  })

  it('leaves Nextcloud Mail’s own outbox to it when it took the message', async () => {
    const d = await queue('nextcloud', mail('Minutes'))
    nc.fail.send = () => {
      throw new Error('It waits in Nextcloud Mail’s outbox, which tries again')
    }
    await off.replayPending('acc')
    expect(pending()).toEqual([])
    expect(store.peek('acc', 'outbox', d.id)).toBeUndefined()
    expect(problems()).toHaveLength(1)
  })

  it('is handed over to send at its time when it was sent for later', async () => {
    const at = Date.now() + 3_600_000
    await queue('nextcloud', mail('Later'), { sendAt: at })
    await off.replayPending('acc')
    expect(nc.calls).toContain(`schedule Later ${at}`)
    expect(nc.calls.some((c) => c.startsWith('send'))).toBe(false)
  })

  it('says it’s lost when the message kept for it is gone', async () => {
    const d = await queue('nextcloud', mail('Minutes'))
    store.disk.delete(`acc|outbox|${d.id}`)
    await off.replayPending('acc')
    expect(problems()).toMatchObject([{ text: 'The message isn’t kept on this computer any more.' }])
  })

  it('keeps a mail server’s message put together in the main process, and sends it from there', async () => {
    const draft = { kind: 'imap' as const, folder: 'Drafts', uid: 4 }
    const d = await queue('imap', mail('Minutes', { draft }))
    expect(mailMain.outboxKeep).toHaveBeenCalledOnce()
    expect(d).toMatchObject({ backend: 'imap', size: 1234, draft })
    expect(off.pendingChanges('acc')[0].lane).toBe('mail-server')

    await off.replayPending('acc')
    expect(mailMain.outboxSend).toHaveBeenCalledWith('acc', d.id)
    expect(imap.calls).toContain(`deleteDraft ${JSON.stringify(draft)}`)
  })

  it('can be taken out before it goes, and then is never sent', async () => {
    const d = await queue('nextcloud', mail('Minutes'))
    await outbox.dropFromOutbox('acc', sendChange())
    expect(pending()).toEqual([])
    expect(store.peek('acc', 'outbox', d.id)).toBeUndefined()
    await off.replayPending('acc')
    expect(nc.calls).toEqual([])
  })

  it('is read back to write on it again', async () => {
    const d = await queue('nextcloud', mail('Minutes', { html: '<p>Hello</p>' }))
    expect(await outbox.openOutbox('acc', d)).toMatchObject({
      html: '<p>Hello</p>',
      text: 'Hello',
      plain: false
    })
  })

  it('is sent once after a restart', async () => {
    await queue('nextcloud', mail('Minutes'))
    await boot()
    await off.replayPending('acc')
    await boot()
    await off.replayPending('acc')
    expect(nc.calls.filter((c) => c.startsWith('send'))).toEqual(['send Minutes'])
  })

  it('goes in order with the changes made before it, in its lane', async () => {
    const backend = mo.offlineMail('acc', 'nextcloud')
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    await backend.setFlags([message('3')], { seen: true })
    await outbox.putInOutbox('acc', 'nextcloud', mail('Minutes'), {})
    await backend.move([message('3')], ARCHIVE)
    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    await off.replayPending('acc')
    expect(nc.calls).toEqual([
      'flags INBOX/3 {"seen":true}',
      'accounts',
      'send Minutes',
      'move INBOX/3 to Archive'
    ])
  })
})
