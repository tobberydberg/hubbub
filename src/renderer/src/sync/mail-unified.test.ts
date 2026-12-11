import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import {
  fakeMail,
  fakeOffline,
  memoryStorage,
  message,
  type FakeMail,
  type FakeOffline
} from './offline-test-kit'

// All accounts: one kind of folder (Inbox, Archive, …) of every mail account as one list. Each account's
// folder is read on its own and merged newest first; what's done to its messages is done in each one's
// own account, with one Undo; an account that can't be read leaves the others shown.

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

type Mail = typeof import('./mail')
type MailStore = typeof import('@renderer/store/mail')
type Prefs = typeof import('@renderer/store/prefs')

let store: FakeOffline
let nc: FakeMail
let mail: Mail
let ms: MailStore
let prefs: Prefs

const box = (account: string, id: string, role: MailFolder['role']): MailFolder => ({
  id,
  account,
  path: id,
  delimiter: '/',
  role,
  unread: 0,
  selectable: true
})

const HOME = { id: 'home', email: 'me@home.test', name: 'Me', identities: [] }
const WORK = { id: 'work', email: 'me@work.test', name: 'Me', identities: [] }
const FOLDERS: Record<string, MailFolder[]> = {
  home: [box('home', 'h-in', 'inbox'), box('home', 'h-archive', 'archive'), box('home', 'h-trash', 'trash')],
  work: [box('work', 'w-in', 'inbox'), box('work', 'w-archive', 'archive')]
}

const NOW = Date.UTC(2026, 11, 1)
/** A message of an account's inbox, `ago` minutes old */
const mailOf = (account: 'home' | 'work', id: string, ago: number, more: Partial<MailSummary> = {}) =>
  message(id, account === 'home' ? 'h-in' : 'w-in', { account, date: NOW - ago * 60_000, ...more })

const ids = (): string[] => ms.mailOf('acc')!.list!.messages.map((m) => m.id)
const UNIFIED_INBOX = { kind: 'unified', role: 'inbox' } as const

async function boot(): Promise<void> {
  vi.resetModules()
  vi.stubGlobal('window', {
    hubbub: { offline: store, mail: { keepFiles: async () => undefined } },
    localStorage: memoryStorage()
  })
  mail = await import('./mail')
  ms = await import('@renderer/store/mail')
  prefs = await import('@renderer/store/prefs')
  const app = await import('@renderer/store/app')
  app.useApp.setState((s) => {
    s.networkOnline = true
    s.accounts.acc = { status: 'online', info: { userId: 'alice' }, rooms: {} } as never
  })
  prefs.usePrefs.setState({ mailUnified: { acc: ['inbox', 'archive'] } })
  nc.accounts = async () => [HOME, WORK]
  nc.folders = async (account) => FOLDERS[account]
  nc.ensureRole = async (account, role) => FOLDERS[account].find((f) => f.role === role)!
}

function showUnified(): void {
  ms.updateMail(
    'acc',
    (m) => {
      m.accounts = [HOME, WORK]
      m.folders = FOLDERS
      m.place = UNIFIED_INBOX
    },
    'nextcloud'
  )
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('localStorage', memoryStorage())
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.toasts = []
  store = fakeOffline()
  nc = fakeMail('nextcloud')
  h.backends = { nextcloud: nc }
  await boot()
  showUnified()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the list of All accounts', () => {
  it('merges the inboxes newest first, and reads further only where the others wait for', async () => {
    const asked: string[] = []
    nc.list = async (f, cursor) => {
      asked.push(`${f.id} ${cursor ?? ''}`)
      if (f.id === 'w-in') return { messages: [mailOf('work', 'w1', 10), mailOf('work', 'w2', 40)] }
      return cursor
        ? { messages: [mailOf('home', 'h3', 50)] }
        : { messages: [mailOf('home', 'h1', 1), mailOf('home', 'h2', 20)], next: 'h-p2' }
    }
    await mail.loadList('acc')
    // w2 waits: home may have more between 20 and 40 minutes ago
    expect(ids()).toEqual(['h1', 'w1', 'h2'])
    expect(ms.mailOf('acc')!.list!.next).toBeDefined()

    asked.length = 0
    await mail.loadList('acc', true)
    expect(asked).toEqual(['h-in h-p2'])
    expect(ids()).toEqual(['h1', 'w1', 'h2', 'w2', 'h3'])
    expect(ms.mailOf('acc')!.list!.next).toBeUndefined()

    // Looking again quietly keeps what was read, with what's new on top
    nc.list = async (f) =>
      f.id === 'h-in'
        ? { messages: [mailOf('home', 'h0', 0), mailOf('home', 'h1', 1)], next: 'h-again' }
        : { messages: [mailOf('work', 'w1', 10), mailOf('work', 'w2', 40)] }
    await mail.refreshMail('acc')
    expect(ids()).toEqual(['h0', 'h1', 'w1', 'h2', 'w2', 'h3'])
  })

  it('searches every account’s folder', async () => {
    const asked: string[] = []
    nc.list = async (f, _cursor, query) => {
      asked.push(`${f.id} ${query?.text.join(' ') ?? ''}`)
      return { messages: f.id === 'w-in' ? [mailOf('work', 'w1', 10)] : [] }
    }
    await mail.searchMail('acc', 'budget')
    expect(asked.sort()).toEqual(['h-in budget', 'w-in budget'])
    expect(ids()).toEqual(['w1'])
  })

  it('shows the other accounts when one can’t be read, saying which', async () => {
    nc.list = async (f) => {
      if (f.id === 'h-in') throw new Error('Login failed')
      return { messages: [mailOf('work', 'w1', 10)] }
    }
    await mail.loadList('acc')
    expect(ids()).toEqual(['w1'])
    expect(ms.mailOf('acc')!.list!.error).toBe('Couldn’t read me@home.test: Login failed')
  })

  it('shows the same mail to two accounts once in each, as conversations of their own', async () => {
    const same = { messageId: '<news@example.test>' }
    nc.list = async (f) => ({
      messages: [f.id === 'h-in' ? mailOf('home', 'h1', 5, same) : mailOf('work', 'w1', 5, same)]
    })
    await mail.loadList('acc')
    expect(mail.listRows('acc').map((c) => c.messages.map((m) => m.account))).toEqual([['home'], ['work']])
  })

  it('reads the inboxes kept on this computer when the server can’t be reached', async () => {
    let down = false
    nc.list = async (f) => {
      if (down) throw new Error('The server refused the connection (ECONNREFUSED)')
      return {
        messages: [f.id === 'h-in' ? mailOf('home', 'h1', 5) : mailOf('work', 'w1', 10)],
        next: 'more'
      }
    }
    await mail.loadList('acc')
    await vi.advanceTimersByTimeAsync(0)
    down = true
    await mail.openPlace('acc', UNIFIED_INBOX)
    expect(ids()).toEqual(['h1', 'w1'])
    expect(ms.mailOf('acc')!.list!.error).toBeUndefined()
  })
})

describe('acting on messages of several accounts', () => {
  beforeEach(async () => {
    nc.list = async (f) => ({
      messages: f.id === 'h-in' ? [mailOf('home', 'h1', 1)] : [mailOf('work', 'w1', 10)]
    })
    await mail.loadList('acc')
  })

  it('archives each in its own account’s Archive, with one Undo that takes all back', async () => {
    const all = ms.mailOf('acc')!.list!.messages
    nc.calls.length = 0
    await mail.archive('acc', all)
    expect(nc.calls.filter((c) => c.startsWith('move'))).toEqual([
      'move h-in/h1 to h-archive',
      'move w-in/w1 to w-archive'
    ])
    expect(ids()).toEqual([])
    expect(h.toasts.map((t) => t.text)).toEqual(['Archived 2 messages'])

    nc.server.set('h-archive', new Map([['<h1@example.test>', 'h9']]))
    nc.server.set('w-archive', new Map([['<w1@example.test>', 'w9']]))
    nc.calls.length = 0
    h.toasts.find((t) => t.action)!.action!.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(nc.calls.filter((c) => c.startsWith('move'))).toEqual([
      'move h-archive/h9 to h-in',
      'move w-archive/w9 to w-in'
    ])
  })

  it('makes no move across accounts', async () => {
    const all = ms.mailOf('acc')!.list!.messages
    expect(await mail.moveMessages('acc', all, FOLDERS.home[1])).toBe(false)
    expect(h.toasts.map((t) => t.kind)).toEqual(['error'])
  })

  it('takes a message moved away out of the list, and opens what’s in the place shown', async () => {
    const [h1] = ms.mailOf('acc')!.list!.messages
    expect(mail.inPlace('acc', h1)).toBe(true)
    expect(mail.inPlace('acc', message('s1', 'h-archive', { account: 'home' }))).toBe(false)
  })
})

describe('the place', () => {
  it('stays when Mail is read again, and goes back to the first inbox once switched off', async () => {
    nc.list = async () => ({ messages: [] })
    await mail.loadMail('acc')
    expect(ms.mailOf('acc')!.place).toEqual(UNIFIED_INBOX)

    prefs.usePrefs.setState({ mailUnified: { acc: ['archive'] } })
    mail.leaveUnified('acc')
    expect(ms.mailOf('acc')!.place).toEqual({ kind: 'folder', account: 'home', folder: 'h-in' })

    ms.updateMail('acc', (m) => void (m.place = UNIFIED_INBOX))
    await mail.loadMail('acc')
    expect(ms.mailOf('acc')!.place).toEqual({ kind: 'folder', account: 'home', folder: 'h-in' })
  })

  it('isn’t shown with one mail account', async () => {
    expect(mail.unifiedShown('acc')).toEqual(['inbox', 'archive'])
    ms.updateMail('acc', (m) => void (m.accounts = [HOME]))
    expect(mail.unifiedShown('acc')).toEqual([])
  })
})
