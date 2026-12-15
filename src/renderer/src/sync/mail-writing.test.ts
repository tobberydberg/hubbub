import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

// Writing mail: nothing typed is ever lost. What's typed in the editor lives only there until it's read,
// so when the editor goes away (the composer made smaller, another part of Hubbub shown, another message
// taken up) it's kept in the message first. Several messages can be written at once: those not shown are
// put aside, saved as drafts. Everything being written is kept on this computer too, and comes back when
// Hubbub starts again. Closing keeps the draft (asking first when something isn't saved yet); throwing one
// away can be undone.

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
type App = typeof import('@renderer/store/app')

let store: FakeOffline
let storage: Storage
let nc: FakeMail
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

const html = (more: Partial<Compose> = {}): Compose =>
  writing({ plain: false, startHtml: '<div>Start</div>', text: 'Start', ...more })
/** The editor of the composer, holding what was typed */
const editor = (id: string, typed: string): void =>
  mail.setEditorReader(id, () => ({ html: `<div>${typed}</div>`, text: typed }))
/** What each draft saved held */
const saved: { subject: string; html?: string; text: string }[] = []
const recordDrafts = (): void => {
  saved.length = 0
  nc.fail.saveDraft = ([m]) => {
    const x = m as { subject: string; html?: string; text: string }
    saved.push({ subject: x.subject, html: x.html, text: x.text })
  }
}
const shelf = (): Compose[] => ms.useMail.getState().shelf

describe('what’s typed in the editor', () => {
  it('stays in the message when the editor goes away, and the draft saves it', async () => {
    recordDrafts()
    ms.useMail.setState((s) => void (s.compose = html({ saved: 'changed' })))
    editor('c1', 'Typed before it was made smaller')
    // The composer made smaller, or Mail left for another part: the editor goes
    mail.setEditorReader('c1', null)
    expect(compose()).toMatchObject({
      startHtml: '<div>Typed before it was made smaller</div>',
      text: 'Typed before it was made smaller'
    })
    expect(await mail.saveCompose()).toBe(true)
    expect(saved).toEqual([
      {
        subject: 'Minutes',
        html: '<div>Typed before it was made smaller</div>',
        text: 'Typed before it was made smaller'
      }
    ])
  })

  it('is kept when the composer is made smaller, and saved from there while it is', async () => {
    recordDrafts()
    ms.useMail.setState((s) => void (s.compose = html({ saved: 'changed' })))
    let shown = true
    mail.setEditorReader('c1', () => (shown ? { html: '<div>Typed</div>', text: 'Typed' } : null))
    mail.minimizeCompose(true)
    shown = false
    expect(compose()).toMatchObject({ minimized: true, startHtml: '<div>Typed</div>' })
    await mail.saveCompose()
    expect(saved[0]).toMatchObject({ html: '<div>Typed</div>', text: 'Typed' })
    mail.minimizeCompose(false)
    expect(compose()).toMatchObject({ minimized: false, startHtml: '<div>Typed</div>' })
  })

  it('is read only from the editor showing that message', async () => {
    recordDrafts()
    ms.useMail.setState((s) => void (s.compose = html({ id: 'c2', saved: 'changed', subject: 'Other' })))
    // The editor of c1 hasn't gone yet when c2 is in the composer
    editor('c1', 'Text of c1')
    await mail.saveCompose()
    expect(saved).toEqual([{ subject: 'Other', html: '<div>Start</div>', text: 'Start' }])
  })
})

describe('writing several messages', () => {
  it('puts the message being written aside, saved with what was typed, when a new one is started', async () => {
    recordDrafts()
    ms.useMail.setState((s) => void (s.compose = html({ saved: 'changed' })))
    editor('c1', 'First message')
    await mail.newMessage('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(compose()?.id).not.toBe('c1')
    expect(shelf()).toMatchObject([{ id: 'c1', minimized: true, startHtml: '<div>First message</div>' }])
    expect(saved).toEqual([{ subject: 'Minutes', html: '<div>First message</div>', text: 'First message' }])
    expect(shelf()[0]).toMatchObject({ saved: 'saved', draft: { kind: 'nextcloud', id: 1 } })
  })

  it('doesn’t keep a new message nothing was written in', async () => {
    write({ saved: 'new' })
    await mail.newMessage('acc')
    expect(shelf()).toEqual([])
    expect(nc.calls).toEqual([])
  })

  it('takes one put aside up again, as it was, and puts the one in the composer aside', async () => {
    ms.useMail.setState((s) => {
      s.compose = html({ id: 'c2', subject: 'Second', saved: 'saved', draft: { kind: 'nextcloud', id: 2 } })
      s.shelf = [
        html({
          id: 'c1',
          minimized: true,
          startHtml: '<div>First</div>',
          saved: 'saved',
          draft: { kind: 'nextcloud', id: 1 }
        })
      ]
    })
    editor('c2', 'Second, typed on')
    mail.takeUpCompose('c1')
    expect(compose()).toMatchObject({ id: 'c1', minimized: false, startHtml: '<div>First</div>' })
    expect(shelf()).toMatchObject([{ id: 'c2', minimized: true, startHtml: '<div>Second, typed on</div>' }])
  })

  it('saves and closes one put aside from its bar', async () => {
    ms.useMail.setState((s) => void (s.shelf = [html({ id: 'c1', minimized: true, saved: 'changed' })]))
    await mail.closeCompose('save', 'c1')
    expect(nc.calls).toEqual(['saveDraft Minutes'])
    expect(shelf()).toEqual([])
    expect(toastTexts()).toContain('Saved in Drafts')
  })

  it('asks before closing one put aside from its bar with something unsaved, as the composer does', async () => {
    const ask = await import('./mail-close')
    ms.useMail.setState((s) => void (s.shelf = [html({ id: 'c1', minimized: true, saved: 'changed' })]))
    ask.closeFromBar('c1')
    expect(ask.useCloseAsk.getState()).toEqual({ id: 'c1', how: 'bar' })
    expect(nc.calls).toEqual([])
    // Cancel: the bar stays as it was
    ask.answerBar('cancel')
    expect(ask.useCloseAsk.getState().id).toBeNull()
    expect(shelf()).toHaveLength(1)
    // Save draft
    ask.closeFromBar('c1')
    ask.answerBar('save')
    await vi.advanceTimersByTimeAsync(0)
    expect(nc.calls).toEqual(['saveDraft Minutes'])
    expect(shelf()).toEqual([])
  })

  it('throws one put aside away when Discard is chosen from its bar', async () => {
    const ask = await import('./mail-close')
    ms.useMail.setState((s) => void (s.shelf = [html({ id: 'c1', minimized: true, saved: 'changed' })]))
    ask.closeFromBar('c1')
    ask.answerBar('discard')
    expect(shelf()).toEqual([])
    expect(toastTexts()).toContain('Draft discarded')
  })

  it('closes one already saved from its bar without asking', async () => {
    const ask = await import('./mail-close')
    const c = html({ id: 'c1', minimized: true, saved: 'saved', draft: { kind: 'nextcloud', id: 7 } })
    ms.useMail.setState((s) => void (s.shelf = [c]))
    ask.closeFromBar('c1')
    await vi.advanceTimersByTimeAsync(0)
    expect(ask.useCloseAsk.getState().id).toBeNull()
    expect(shelf()).toEqual([])
  })

  it('keeps what’s being written when Mail’s settings change, to be saved anew', async () => {
    ms.useMail.setState(
      (s) => void (s.compose = html({ saved: 'saved', draft: { kind: 'nextcloud', id: 4 } }))
    )
    editor('c1', 'Typed')
    mail.forgetMail('acc')
    expect(compose()).toBeNull()
    expect(shelf()).toMatchObject([{ id: 'c1', startHtml: '<div>Typed</div>', saved: 'changed' }])
    expect(shelf()[0].draft).toBeUndefined()
  })
})

describe('quitting Hubbub while writing', () => {
  it('brings back what was being written, put aside, and saves it as a draft', async () => {
    ms.useMail.setState((s) => {
      s.compose = html({
        saved: 'changed',
        attachments: [
          { uid: 'u1', kind: 'file', name: 'a.txt', type: 'text/plain', data: new Uint8Array([104, 105]) }
        ]
      })
      s.shelf = [writing({ id: 'c0', subject: 'Put aside', saved: 'changed', minimized: true })]
    })
    editor('c1', 'Typed just before quitting')
    // It's kept a moment after the last change
    mail.changeCompose(() => undefined)
    await vi.advanceTimersByTimeAsync(1000)

    await quitAndStart()
    recordDrafts()
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(compose()).toBeNull()
    expect(
      shelf()
        .map((c) => c.id)
        .sort()
    ).toEqual(['c0', 'c1'])
    const c1 = shelf().find((c) => c.id === 'c1')!
    expect(c1).toMatchObject({
      minimized: true,
      startHtml: '<div>Typed just before quitting</div>',
      sending: false
    })
    expect([...(c1.attachments[0] as { data: Uint8Array }).data]).toEqual([104, 105])
    expect(saved.map((d) => d.subject).sort()).toEqual(['Minutes', 'Put aside'])

    // Given out once: not again when Mail starts over
    await mail.loadMail('acc')
    await vi.advanceTimersByTimeAsync(0)
    expect(shelf()).toHaveLength(2)
  })

  it('lets go of a message once it’s closed into Drafts', async () => {
    ms.useMail.setState((s) => void (s.compose = html({ saved: 'changed' })))
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.peek('acc', 'outbox', 'writing-c1')).toMatchObject({ subject: 'Minutes' })
    await mail.closeCompose('save')
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.peek('acc', 'outbox', 'writing-c1')).toBeUndefined()
    expect(JSON.parse(storage.getItem('hubbub-mail-writing') ?? '[]')).toEqual([])
  })
})

describe('closing and throwing away', () => {
  it('closes a message nothing was written in without a trace', async () => {
    write({ saved: 'new' })
    await mail.closeCompose('save')
    expect(compose()).toBeNull()
    expect(nc.calls).toEqual([])
    expect(toastTexts()).toEqual([])
  })

  it('puts the message aside, kept and tried again, when the draft can’t be saved on closing', async () => {
    write({ saved: 'changed' })
    nc.fail.saveDraft = () => {
      throw new Error('Mailbox full')
    }
    await mail.closeCompose('save')
    expect(compose()).toBeNull()
    expect(shelf()).toMatchObject([{ id: 'c1', saved: 'failed' }])
    expect(toastTexts()).toContain(
      'The draft couldn’t be saved to the server. It’s kept on this computer and saved as soon as it can be.'
    )
    // Tried again by itself
    nc.fail = {}
    await vi.advanceTimersByTimeAsync(10_000)
    expect(shelf()[0]).toMatchObject({ saved: 'saved', draft: { kind: 'nextcloud', id: 1 } })
    expect(shelf()[0].error).toBeUndefined()
  })

  it('throws the draft away only once the time to take it back is over', async () => {
    write({ saved: 'saved', draft: { kind: 'nextcloud', id: 7 } })
    await mail.closeCompose('discard')
    expect(compose()).toBeNull()
    expect(nc.calls).toEqual([])
    await vi.advanceTimersByTimeAsync(mail.DISCARD_UNDO)
    expect(nc.calls).toEqual(['deleteDraft {"kind":"nextcloud","id":7}'])
  })

  it('brings the message back as it was with Undo, and keeps its draft', async () => {
    ms.useMail.setState(
      (s) => void (s.compose = html({ saved: 'saved', draft: { kind: 'nextcloud', id: 7 } }))
    )
    editor('c1', 'Typed')
    mail.discardCompose()
    expect(compose()).toBeNull()
    undoButton()()
    expect(compose()).toMatchObject({
      id: 'c1',
      startHtml: '<div>Typed</div>',
      draft: { kind: 'nextcloud', id: 7 }
    })
    await vi.advanceTimersByTimeAsync(mail.DISCARD_UNDO)
    expect(nc.calls.filter((x) => /Draft|remove/.test(x))).toEqual([])
  })

  it('also throws away the draft it was opened from', async () => {
    const was = message('5', 'Drafts')
    write({ saved: 'saved', replaces: was })
    mail.discardCompose()
    await vi.advanceTimersByTimeAsync(mail.DISCARD_UNDO)
    expect(nc.calls).toContain('remove Drafts/5')
  })

  it('closes once when closed twice at the same time (a double click, Escape and X)', async () => {
    write({ saved: 'changed' })
    await Promise.all([mail.closeCompose('save'), mail.closeCompose('save')])
    expect(nc.calls).toEqual(['saveDraft Minutes'])
    expect(toastTexts()).toEqual(['Saved in Drafts'])
  })

  it('saves again on closing when more was typed while the last save ran', async () => {
    write({ saved: 'changed' })
    const slow = deferred()
    const save = nc.saveDraft
    nc.saveDraft = async (m, previous) => {
      if (!previous) await slow.promise
      return save(m, previous)
    }
    const closing = mail.closeCompose('save')
    await vi.advanceTimersByTimeAsync(0)
    mail.changeCompose((c) => void (c.text = 'Hello Anna, more'))
    slow.resolve()
    await closing
    expect(nc.calls).toEqual(['saveDraft Minutes', 'saveDraft Minutes over {"kind":"nextcloud","id":1}'])
    expect(compose()).toBeNull()
  })

  it('throws away a message nothing was written in without asking to undo', async () => {
    write({ saved: 'new' })
    mail.discardCompose()
    expect(compose()).toBeNull()
    expect(toastTexts()).toEqual([])
  })
})

describe('writing in a window of its own', () => {
  const windows = (): Compose[] => shelf().filter((c) => c.window)

  it('moves the message in the composer into its own window, with what was typed', () => {
    ms.useMail.setState((s) => void (s.compose = html({ saved: 'changed' })))
    editor('c1', 'Typed before popping out')
    mail.popOutCompose()
    expect(compose()).toBeNull()
    expect(windows()).toMatchObject([
      { id: 'c1', window: true, minimized: false, startHtml: '<div>Typed before popping out</div>' }
    ])
  })

  it('opens new messages in their own window when chosen, leaving the composer as it is', async () => {
    const prefs = await import('@renderer/store/prefs')
    prefs.usePrefs.setState({ mailComposeWindow: true })
    write({ id: 'c0', saved: 'changed' })
    await mail.newMessage('acc', { subject: 'In a window' })
    expect(compose()?.id).toBe('c0')
    expect(windows()).toMatchObject([{ subject: 'In a window', window: true, minimized: false }])
  })

  it('keeps the message as a bar, saved as a draft, when its window is closed', async () => {
    recordDrafts()
    ms.useMail.setState((s) => void (s.shelf = [html({ window: true, saved: 'changed' })]))
    editor('c1', 'Typed in the window')
    mail.composeWindowClosed('c1')
    await vi.advanceTimersByTimeAsync(0)
    expect(shelf()).toMatchObject([{ id: 'c1', window: false, minimized: true }])
    expect(saved).toEqual([
      { subject: 'Minutes', html: '<div>Typed in the window</div>', text: 'Typed in the window' }
    ])
  })

  it('lets a window with nothing written in it just go', () => {
    ms.useMail.setState((s) => void (s.shelf = [writing({ window: true, text: '', to: [], subject: '' })]))
    ms.useMail.setState((s) => void (s.shelf[0].start = s.shelf[0].text))
    mail.composeWindowClosed('c1')
    expect(shelf()).toEqual([])
  })

  it('sends from its window, which closes, and Undo brings it back in a window', async () => {
    ms.useMail.setState((s) => void (s.shelf = [writing({ window: true })]))
    const sending = mail.sendCompose(undefined, 'c1')
    await vi.advanceTimersByTimeAsync(0)
    expect(shelf()).toEqual([])
    undoButton()()
    await sending
    expect(windows()).toMatchObject([{ id: 'c1', sending: false }])
    expect(compose()).toBeNull()
  })

  it('brings a message thrown away from its window back there with Undo', () => {
    ms.useMail.setState(
      (s) => void (s.shelf = [html({ window: true, saved: 'saved', draft: { kind: 'nextcloud', id: 7 } })])
    )
    mail.discardCompose('c1')
    expect(shelf()).toEqual([])
    undoButton()()
    expect(windows()).toMatchObject([{ id: 'c1' }])
    expect(compose()).toBeNull()
  })

  it('puts it back in the composer, and the one there aside', () => {
    ms.useMail.setState((s) => {
      s.compose = html({ id: 'c2', subject: 'Second', saved: 'saved', draft: { kind: 'nextcloud', id: 2 } })
      s.shelf = [html({ window: true })]
    })
    mail.popInCompose('c1')
    expect(compose()).toMatchObject({ id: 'c1', window: false, minimized: false })
    expect(shelf()).toMatchObject([{ id: 'c2', minimized: true }])
  })
})
