import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MailSummary } from '@shared/mail'
import { checkSent, SEND_KIND } from '@renderer/lib/mail-outbox'
import type { Compose } from '@renderer/store/mail'
import {
  deferred,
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

// Writing and sending mail: a message sent can be taken back for a few seconds (Undo), and from "Send"
// until the server has it, it's also kept on this computer, so quitting Hubbub in between loses nothing
// and sends nothing twice. Without a connection it waits in the Outbox. Drafts are saved one save at a
// time, so there's never a second draft of the same message. And the message list, page by page.

const h = vi.hoisted(() => ({
  toasts: [] as { text: string; kind?: string; action?: { label: string; run: () => void } }[],
  backends: {} as Record<string, unknown>
}))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string, kind?: string, action?: { label: string; run: () => void }) =>
    void h.toasts.push({ text, kind, action })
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
vi.mock('./actions', () => ({ showView: () => undefined }))
vi.mock('./calendar', () => ({ myAddresses: () => [] }))
vi.mock('./correspondents', () => ({
  noteMail: () => undefined,
  noteSent: () => undefined,
  scanCorrespondents: async () => undefined
}))
vi.mock('./desktop-notify', () => ({ desktopNotify: () => undefined, kindLabel: (k: string) => k }))
vi.mock('./focus', () => ({ focusAllows: () => true }))
vi.mock('./features', () => ({ featureOn: () => true, hasMail: async () => true }))
vi.mock('./mail-invitations', () => ({ onMailSourceChanged: () => undefined, sourceOf: () => 'nextcloud' }))

type Offline = typeof import('./offline')
type Mail = typeof import('./mail')
type MailStore = typeof import('@renderer/store/mail')
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let storage: Storage
let nc: FakeMail
let off: Offline
let mail: Mail
let ms: MailStore
let app: App

const INBOX = folder('INBOX', 'inbox')
const SENT = folder('Sent', 'sent')
const DRAFTS = folder('Drafts', 'drafts')

async function boot(status: 'online' | 'offline' = 'online'): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: { offline: store, mail: { keepFiles: async () => undefined } },
    localStorage: storage
  })
  off = await import('./offline')
  mail = await import('./mail')
  ms = await import('@renderer/store/mail')
  app = await import('@renderer/store/app')
  const prefs = await import('@renderer/store/prefs')
  prefs.usePrefs.setState({ mailUndoSend: 5 })
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status, info: { userId: 'alice' }, rooms: {} } as never
  })
  nc.folders = async () => [INBOX, SENT, DRAFTS]
}

/** Mail shows the Inbox, its accounts and folders read */
function showInbox(): void {
  ms.updateMail(
    'acc',
    (m) => {
      m.accounts = [{ id: MAIL_ACCOUNT, email: ME.email, name: ME.name, identities: [ME] }]
      m.folders = { [MAIL_ACCOUNT]: [INBOX, SENT, DRAFTS] }
      m.place = { kind: 'folder', account: MAIL_ACCOUNT, folder: 'INBOX' }
    },
    'nextcloud'
  )
}

const writing = (more: Partial<Compose> = {}): Compose => ({
  id: 'c1',
  accountId: 'acc',
  account: MAIL_ACCOUNT,
  identityId: ME.id,
  to: [{ email: 'anna@example.test' }],
  cc: [],
  bcc: [],
  showCc: false,
  showBcc: false,
  subject: 'Minutes',
  startHtml: '',
  text: 'Hello Anna',
  plain: true,
  attachments: [],
  receipt: false,
  security: { protocol: 'smime', sign: false, encrypt: false },
  saved: 'new',
  sending: false,
  minimized: false,
  ...more
})

const compose = (): Compose | null => ms.useMail.getState().compose
const write = (c: Partial<Compose> = {}): void => ms.useMail.setState((s) => void (s.compose = writing(c)))
const sends = (): string[] => nc.calls.filter((c) => c.startsWith('send'))
const unsentNotes = (): unknown => JSON.parse(storage.getItem('hubbub-mail-unsent') ?? '[]')
const toastTexts = (): string[] => h.toasts.map((t) => t.text)
const undoButton = (): (() => void) => h.toasts.find((t) => t.action?.label === 'Undo')!.action!.run

/** Hubbub quits: what it was waiting for never comes */
async function quitAndStart(): Promise<void> {
  vi.clearAllTimers()
  h.toasts = []
  await boot()
  showInbox()
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  nc = fakeMail('nextcloud')
  h.backends = { nextcloud: nc }
  await boot()
  showInbox()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the people written to lately', () => {
  it('are remembered when a message is sent', async () => {
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(mail.recentRecipients().map((a) => a.email)).toEqual(['anna@example.test'])
  })

  it('don’t keep a message from being sent when what was kept of them isn’t a list of addresses', async () => {
    for (const kept of ['{"anna":1}', '[{"name":"No address"},null,{"email":"ben@example.test"}]']) {
      storage.setItem('hubbub-mail-recent', kept)
      write()
      const sending = mail.sendCompose()
      await vi.advanceTimersByTimeAsync(5000)
      await sending
      expect(mail.recentRecipients().map((a) => a.email)).toEqual(
        kept.includes('ben') ? ['anna@example.test', 'ben@example.test'] : ['anna@example.test']
      )
    }
    expect(sends()).toEqual(['send Minutes', 'send Minutes'])
  })
})

describe('sending, with time to take it back', () => {
  it('sends once the Undo time is over, once, and keeps nothing behind', async () => {
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(0)
    // The composer closes at once; the message is kept on this computer meanwhile
    expect(compose()).toBeNull()
    expect(unsentNotes()).toEqual([{ accountId: 'acc', id: 'c1', state: 'waiting' }])
    expect(store.peek('acc', 'outbox', 'unsent-c1')).toMatchObject({ kind: 'nextcloud' })
    expect(sends()).toEqual([])

    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(sends()).toEqual(['send Minutes'])
    expect(toastTexts()).toEqual(['Sending…', 'Sent'])
    expect(unsentNotes()).toEqual([])
    expect(store.peek('acc', 'outbox', 'unsent-c1')).toBeUndefined()
  })

  it('takes it back to the composer, as written, when Undo is clicked, and sends nothing', async () => {
    write({ subject: 'Minutes', text: 'Hello Anna, the minutes' })
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(1000)
    undoButton()()
    await sending
    expect(compose()).toMatchObject({
      id: 'c1',
      subject: 'Minutes',
      text: 'Hello Anna, the minutes',
      sending: false,
      error: ''
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sends()).toEqual([])
    expect(unsentNotes()).toEqual([])
    expect(store.peek('acc', 'outbox', 'unsent-c1')).toBeUndefined()
  })

  it('sends the same message (its Message-ID) when sent again after Undo, unless it was changed', async () => {
    write()
    let sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(0)
    undoButton()()
    await sending
    const first = compose()!.messageId
    expect(first).toMatch(/^<.+@example\.test>$/)

    h.toasts = []
    sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(sends()).toEqual(['send Minutes'])
    // Changed after Undo: another message, another Message-ID
    write({ messageId: first })
    mail.changeCompose((c) => void (c.text = 'Hello Anna!'))
    expect(compose()!.messageId).toBeUndefined()
  })

  it('doesn’t send twice when Send is clicked again while the keys to sign with are looked up', async () => {
    write({ security: { protocol: 'smime', sign: true, encrypt: false } })
    const lookup = deferred()
    const status = nc.securityStatus
    nc.securityStatus = async (...a) => {
      await lookup.promise
      return status(...a)
    }
    const one = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(0)
    const two = mail.sendCompose()
    lookup.resolve()
    await vi.advanceTimersByTimeAsync(5000)
    await Promise.all([one, two])
    expect(sends()).toEqual(['send Minutes'])
  })

  it('asks for someone to send it to first', async () => {
    write({ to: [] })
    await mail.sendCompose()
    expect(compose()?.error).toBe('Add someone to send it to')
    expect(unsentNotes()).toEqual([])
  })
})

describe('sending without a connection', () => {
  it('puts it in the Outbox, from where it goes once when the server can be reached', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(sends()).toEqual([])
    expect(off.pendingChanges('acc')).toMatchObject([
      { kind: SEND_KIND, label: 'Send “Minutes” to anna@example.test' }
    ])
    expect(toastTexts()).toContain(
      'The server can’t be reached: it waits in the Outbox, and is sent as soon as it can.'
    )
    expect(unsentNotes()).toEqual([])

    app.useApp.setState((s) => void (s.accounts.acc.status = 'online'))
    await off.replayPending('acc')
    await off.replayPending('acc')
    expect(sends()).toEqual(['send Minutes'])
    expect(off.pendingChanges('acc')).toEqual([])
  })

  it('puts it in the Outbox when the try finds no connection (nothing was handed over)', async () => {
    nc.fail.send = () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED')
    }
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(off.pendingChanges('acc')).toMatchObject([{ kind: SEND_KIND }])
    expect(compose()).toBeNull()
  })

  it('brings it back, saying it may have gone out, when the try got no answer and it isn’t in Sent', async () => {
    nc.fail.send = () => {
      throw new Error('net::ERR_TIMED_OUT')
    }
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(off.pendingChanges('acc')).toEqual([])
    expect(compose()?.error).toBe(
      `The server didn’t confirm it. net::ERR_TIMED_OUT: it may have been sent already. ${checkSent()}.`
    )
    expect(nc.calls).toContain(`find Sent ${compose()!.messageId}`)
  })

  it('takes it as sent when the try got no answer but it’s in Sent', async () => {
    write()
    nc.fail.send = () => {
      throw new Error('net::ERR_TIMED_OUT')
    }
    // It went out all the same: Sent has it
    nc.find = async (f, ids) =>
      f.id === 'Sent' ? ids.map((id) => message('99', 'Sent', { messageId: id })) : []
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(compose()).toBeNull()
    expect(toastTexts()).toContain('Sent')
    expect(unsentNotes()).toEqual([])
  })

  it('brings it back with the reason when the server refuses it', async () => {
    nc.fail.send = () => {
      throw new Error('Recipient address rejected')
    }
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(compose()).toMatchObject({
      subject: 'Minutes',
      error: 'It wasn’t sent: Recipient address rejected'
    })
    expect(off.pendingChanges('acc')).toEqual([])
  })
})

describe('quitting Hubbub while a message is on its way out', () => {
  it('sends one still in its Undo time when Hubbub starts again, once, through the Outbox', async () => {
    write()
    void mail.sendCompose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sends()).toEqual([])

    await quitAndStart()
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(sends()).toEqual(['send Minutes'])
    expect(toastTexts()).toContain(
      'A message you sent just before Hubbub quit is in the Outbox, and goes from there.'
    )
    expect(unsentNotes()).toEqual([])

    await quitAndStart()
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(sends()).toEqual(['send Minutes'])
  })

  it('shows one being handed over again, saying it may have gone out', async () => {
    const never = deferred()
    nc.fail.send = () => never.promise
    write()
    void mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    expect(sends()).toEqual(['send Minutes'])
    expect(unsentNotes()).toEqual([{ accountId: 'acc', id: 'c1', state: 'handed' }])

    await quitAndStart()
    nc.fail = {}
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(sends()).toEqual(['send Minutes'])
    expect(compose()).toMatchObject({
      id: 'c1',
      subject: 'Minutes',
      text: 'Hello Anna',
      error: `Hubbub quit while this message was being sent: it may have been sent already. ${checkSent()}.`
    })
  })

  it('lets one being handed over go when it’s in Sent', async () => {
    const never = deferred()
    nc.fail.send = () => never.promise
    write()
    void mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)

    await quitAndStart()
    nc.find = async (f, ids) =>
      f.id === 'Sent' ? ids.map((id) => message('99', 'Sent', { messageId: id })) : []
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(compose()).toBeNull()
    expect(unsentNotes()).toEqual([])
  })

  it('shows one that had been taken back again', async () => {
    write({ id: 'other' })
    write()
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(0)
    // Another message is being written meanwhile: the one taken back waits for it
    write({ id: 'other', subject: 'Other' })
    undoButton()()
    await sending
    expect(compose()?.id).toBe('other')
    expect(unsentNotes()).toEqual([{ accountId: 'acc', id: 'c1', state: 'returned' }])

    await quitAndStart()
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(compose()).toMatchObject({ id: 'c1', subject: 'Minutes', text: 'Hello Anna' })
    expect(sends()).toEqual([])
  })
})

describe('saving the draft', () => {
  it('makes one draft and saves over it after, also when asked again while saving', async () => {
    write()
    const slow = deferred()
    const save = nc.saveDraft
    nc.saveDraft = async (m, previous) => {
      const ref = await save(m, previous)
      if (!previous) await slow.promise
      return ref
    }
    const first = mail.saveCompose()
    await vi.advanceTimersByTimeAsync(0)
    // Typed on while it saves
    mail.changeCompose((c) => void (c.text = 'Hello Anna, more'))
    const second = mail.saveCompose()
    slow.resolve()
    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(nc.calls).toEqual(['saveDraft Minutes', 'saveDraft Minutes over {"kind":"nextcloud","id":1}'])
    expect(compose()).toMatchObject({ saved: 'saved', draft: { kind: 'nextcloud', id: 1 } })
  })

  it('doesn’t save again when nothing was typed while the save ran', async () => {
    write()
    const first = mail.saveCompose()
    const second = mail.saveCompose()
    await Promise.all([first, second])
    expect(nc.calls).toEqual(['saveDraft Minutes'])
  })

  it('leaves the message "changed" when typed on during the save, so the next save has it', async () => {
    write()
    const slow = deferred()
    const save = nc.saveDraft
    nc.saveDraft = async (m, previous) => {
      await slow.promise
      return save(m, previous)
    }
    const saving = mail.saveCompose()
    mail.changeCompose((c) => void (c.text = 'Hello Anna, more'))
    slow.resolve()
    await saving
    expect(compose()?.saved).toBe('changed')
  })

  it('keeps the text and says so when the draft can’t be saved', async () => {
    write()
    nc.fail.saveDraft = () => {
      throw new Error('Mailbox full')
    }
    expect(await mail.saveCompose()).toBe(false)
    expect(compose()).toMatchObject({
      text: 'Hello Anna',
      saved: 'failed',
      error: 'The draft couldn’t be saved: Mailbox full'
    })
  })

  it('needs a connection to save (offline it stays in the composer)', async () => {
    app.useApp.setState((s) => void (s.accounts.acc.status = 'offline'))
    vi.stubGlobal('navigator', { onLine: false })
    write()
    expect(await mail.saveCompose()).toBe(false)
    expect(compose()?.error).toMatch(/needs a connection/)
    expect(nc.calls).toEqual([])
  })

  it('sends with the draft, which the server then takes out of Drafts', async () => {
    write({ draft: { kind: 'nextcloud', id: 7 } })
    let sentWith: unknown
    nc.fail.send = ([m]) => void (sentWith = (m as { draft?: unknown }).draft)
    const sending = mail.sendCompose()
    await vi.advanceTimersByTimeAsync(5000)
    await sending
    expect(sentWith).toEqual({ kind: 'nextcloud', id: 7 })
  })

  it('throws the draft away when the message is (once it can no longer be taken back)', async () => {
    write({ draft: { kind: 'nextcloud', id: 7 } })
    await mail.closeCompose('discard')
    expect(compose()).toBeNull()
    await vi.advanceTimersByTimeAsync(mail.DISCARD_UNDO)
    expect(nc.calls).toEqual(['deleteDraft {"kind":"nextcloud","id":7}'])
  })

  it('saves before closing when there’s something unsaved', async () => {
    write({ saved: 'changed' })
    await mail.closeCompose('save')
    expect(nc.calls).toEqual(['saveDraft Minutes'])
    expect(compose()).toBeNull()
    expect(toastTexts()).toContain('Saved in Drafts')
  })
})

describe('the message list, page by page', () => {
  const m = (id: number): MailSummary => message(String(id))
  const ids = (): string[] => ms.mailOf('acc')!.list!.messages.map((x) => x.id)

  it('adds the next page below, without the messages it has already', async () => {
    nc.list = async (_f, cursor) =>
      cursor === undefined
        ? { messages: [m(10), m(9)], next: 'p2' }
        : cursor === 'p2'
          ? { messages: [m(9), m(8), m(7)], next: 'p3' }
          : { messages: [m(6)] }
    await mail.loadList('acc')
    expect(ids()).toEqual(['10', '9'])
    await mail.loadList('acc', true)
    expect(ids()).toEqual(['10', '9', '8', '7'])
    await mail.loadList('acc', true)
    expect(ids()).toEqual(['10', '9', '8', '7', '6'])
    expect(ms.mailOf('acc')!.list!.next).toBeUndefined()
    // The end: nothing more is asked for
    const asked = nc.calls.length
    await mail.loadList('acc', true)
    expect(nc.calls.length).toBe(asked)
  })

  it('asks for the next page once, however often it’s asked while it loads', async () => {
    const asked: (string | undefined)[] = []
    nc.list = async (_f, cursor) => {
      asked.push(cursor)
      return cursor ? { messages: [m(8)] } : { messages: [m(10), m(9)], next: 'p2' }
    }
    await mail.loadList('acc')
    await Promise.all([mail.loadList('acc', true), mail.loadList('acc', true)])
    expect(asked).toEqual([undefined, 'p2'])
    expect(ids()).toEqual(['10', '9', '8'])
  })

  it('keeps the later pages read when looking again quietly, with what’s new on top', async () => {
    let first = [m(10), m(9)]
    nc.list = async (_f, cursor) =>
      cursor ? { messages: [m(8), m(7)], next: 'p3' } : { messages: first, next: 'p2' }
    await mail.loadList('acc')
    await mail.loadList('acc', true)
    first = [m(11), m(10)]
    await mail.loadList('acc', false, true)
    expect(ids()).toEqual(['11', '10', '9', '8', '7'])
    expect(ms.mailOf('acc')!.list!.next).toBe('p3')
  })

  it('doesn’t show a page that comes after another folder was opened', async () => {
    const late = deferred<{ messages: MailSummary[] }>()
    nc.list = async (f) => (f.id === 'INBOX' ? late.promise : { messages: [message('5', 'Sent')] })
    const loading = mail.loadList('acc')
    await vi.advanceTimersByTimeAsync(0)
    await mail.openPlace('acc', { kind: 'folder', account: MAIL_ACCOUNT, folder: 'Sent' })
    late.resolve({ messages: [m(10)] })
    await loading
    expect(ids()).toEqual(['5'])
  })

  it('keeps what it shows, with the error, when a page can’t be read', async () => {
    nc.list = async (_f, cursor) => {
      if (cursor) throw new Error('Mailbox is locked')
      return { messages: [m(10)], next: 'p2' }
    }
    await mail.loadList('acc')
    await mail.loadList('acc', true)
    expect(ids()).toEqual(['10'])
    expect(ms.mailOf('acc')!.list).toMatchObject({ loading: false, error: 'Mailbox is locked', next: 'p2' })
  })
})
