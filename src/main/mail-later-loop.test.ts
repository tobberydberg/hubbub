import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutgoingMail } from '@shared/mail'

// The loop that sends scheduled mail and brings snoozed mail back: when it runs, how it tries again,
// and that no message is ever handed to the server twice. Each test gets a fresh module (its timers,
// and what it is sending right now, are the module's own), with storage, IMAP and SMTP faked.

const files = new Map<string, unknown>()
vi.mock('./storage', () => ({
  readJson: (name: string, fallback: unknown) => structuredClone(files.get(name) ?? fallback),
  writeJson: (name: string, value: unknown) => void files.set(name, structuredClone(value))
}))

/** Accounts with a mail server, and whether it can send */
const accounts = new Map<string, { smtp?: object }>()
vi.mock('./imap', () => ({ getImapSettings: (id: string) => accounts.get(id) }))

/** A fake mail server: folders of messages by UID */
const boxes = new Map<string, { uid: number; messageId?: string }[]>()
let nextUid = 100
const flags: { folder: string; uids: number[]; change: object }[] = []
const box = (path: string): { uid: number; messageId?: string }[] => {
  if (!boxes.has(path)) boxes.set(path, [])
  return boxes.get(path) as { uid: number; messageId?: string }[]
}
const hasSnoozed = { now: true }
vi.mock('./mail-imap', () => ({
  folderFor: (_a: string, role: string) =>
    Promise.resolve(
      role === 'snoozed' ? (hasSnoozed.now ? { path: 'Snoozed' } : undefined) : { path: role.toUpperCase() }
    ),
  ensureFolder: () => Promise.resolve('Snoozed'),
  imapEnvelopes: (_a: string, folder: string, uids: number[]) =>
    Promise.resolve(box(folder).filter((m) => uids.includes(m.uid))),
  imapFind: (_a: string, folder: string, ids: string[]) =>
    Promise.resolve(
      box(folder)
        .filter((m) => m.messageId && ids.includes(m.messageId))
        .map((m) => m.uid)
    ),
  imapMove: (_a: string, from: string, uids: number[], to: string) => {
    const map: Record<number, number> = {}
    for (const m of box(from).filter((x) => uids.includes(x.uid))) {
      map[m.uid] = nextUid++
      box(to).push({ ...m, uid: map[m.uid] })
    }
    boxes.set(
      from,
      box(from).filter((x) => !uids.includes(x.uid))
    )
    return Promise.resolve(map)
  },
  imapSetFlags: (_a: string, folder: string, uids: number[], change: object) => {
    flags.push({ folder, uids, change })
    return Promise.resolve()
  }
}))

const online = { now: true }
vi.mock('electron', () => ({ net: { isOnline: () => online.now } }))
const told = vi.fn<(id: string, opts: { title: string; body?: string; tag?: string }) => Promise<unknown>>(
  () => Promise.resolve({ shown: true })
)
vi.mock('./notify', () => ({
  showNotification: (id: string, opts: { title: string; body?: string; tag?: string }) => told(id, opts)
}))
const taskProgress = vi.fn()
vi.mock('./task-progress', () => ({
  setTaskProgress: (...args: unknown[]) => taskProgress(...args)
}))

const inSent = new Set<string>()
const sendMail = vi.fn<(accountId: string, mail: OutgoingMail) => Promise<string>>()
let progress: (sent: number, total: number) => void = () => undefined
vi.mock('./mail-send', () => ({
  sendMail: (accountId: string, mail: OutgoingMail) => sendMail(accountId, mail),
  settle: (_accountId: string, mail: OutgoingMail) => Promise.resolve(structuredClone(mail)),
  sentAlready: (_accountId: string, messageId?: string) => Promise.resolve(inSent.has(messageId ?? '')),
  onSendProgress: (fn: (sent: number, total: number) => void) => void (progress = fn)
}))

/** The module as Hubbub starts it: nothing sending, no timers */
async function fresh() {
  vi.resetModules()
  const later = await import('./mail-later')
  const errors = await import('./mail-send-errors')
  return { ...later, ...errors }
}
type Later = Awaited<ReturnType<typeof fresh>>

const mail: OutgoingMail = {
  from: { email: 'anna@example.com' },
  to: [{ email: 'ben@example.com' }],
  cc: [{ email: 'cia@example.com' }],
  bcc: [{ email: 'dan@example.com' }],
  subject: 'Later',
  text: 'Hi',
  attachments: [{ kind: 'file', name: 'a.txt', type: 'text/plain', data: new Uint8Array([104, 105]) }]
}

/** A send that waits until it's let go */
function held(): { done: (err?: Error) => void } {
  let done: (err?: Error) => void = () => undefined
  sendMail.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => (done = (err) => (err ? reject(err) : resolve('<id@example.com>'))))
  )
  return { done: (err) => done(err) }
}

const stored = (): Record<string, unknown>[] =>
  (files.get('mail-scheduled.json') ?? []) as Record<string, unknown>[]
const window = { webContents: { send: vi.fn() } }
const MINUTE = 60_000

beforeEach(() => {
  files.clear()
  boxes.clear()
  flags.length = 0
  accounts.clear()
  accounts.set('a', { smtp: { host: 'smtp.example.com' } })
  sendMail.mockReset()
  told.mockClear()
  taskProgress.mockClear()
  window.webContents.send.mockClear()
  inSent.clear()
  online.now = true
  hasSnoozed.now = true
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-07T08:00:00Z'))
  // What the loop logs about a failed try
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('scheduling a message', () => {
  let m: Later
  beforeEach(async () => void (m = await fresh()))

  it('needs a way to send mail', async () => {
    accounts.set('b', {})
    await expect(m.schedule('b', mail, Date.now())).rejects.toThrow('Sending mail isn’t set up')
    await expect(m.schedule('nobody', mail, Date.now())).rejects.toThrow('Sending mail isn’t set up')
    expect(stored()).toEqual([])
  })

  it('keeps the message with its attachments, and lists it without its insides', async () => {
    await m.schedule('a', mail, Date.now() + MINUTE)
    const [s] = stored() as { mail: { attachments: { data: string }[] } }[]
    expect(s.mail.attachments[0].data).toBe(Buffer.from('hi').toString('base64'))
    expect(m.scheduledOf('a')).toEqual([
      {
        id: expect.any(String),
        accountId: 'a',
        sendAt: Date.now() + MINUTE,
        subject: 'Later',
        to: [{ email: 'ben@example.com' }, { email: 'cia@example.com' }, { email: 'dan@example.com' }]
      }
    ])
    expect(m.scheduledOf('b')).toEqual([])
  })

  it('lists them by when they go', async () => {
    await m.schedule('a', { ...mail, subject: 'second' }, Date.now() + 2 * MINUTE)
    await m.schedule('a', { ...mail, subject: 'first' }, Date.now() + MINUTE)
    expect(m.scheduledOf('a').map((s) => s.subject)).toEqual(['first', 'second'])
  })

  it('keeps a Message-ID it has already, and makes one on the sender’s domain otherwise', async () => {
    await m.schedule('a', { ...mail, messageId: '<own@example.com>' }, Date.now())
    await m.schedule('a', { ...mail, from: { email: 'no-domain' } }, Date.now())
    const ids = (stored() as { mail: { messageId: string } }[]).map((s) => s.mail.messageId)
    expect(ids[0]).toBe('<own@example.com>')
    expect(ids[1]).toMatch(/^<[\w-]+@hubbub\.local>$/)
  })

  it('refuses an attachment that wasn’t fetched first', async () => {
    const nc = { kind: 'nextcloud' as const, name: 'x', type: 'text/plain', path: '/x' }
    await expect(m.schedule('a', { ...mail, attachments: [nc] }, Date.now())).rejects.toThrow(
      'Attachment not settled'
    )
  })
})

describe('the loop', () => {
  it('first looks ten seconds after start, then every half minute', async () => {
    const m = await fresh()
    await m.schedule('a', mail, Date.now() + 20_000)
    sendMail.mockResolvedValue('<id@example.com>')
    m.startMailLater(() => null)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(sendMail).not.toHaveBeenCalled()
    // At 10 s: not due yet
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sendMail).not.toHaveBeenCalled()
    // At 30 s: due since 20 s
    await vi.advanceTimersByTimeAsync(20_000)
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(m.scheduledOf('a')).toEqual([])
  })

  it('isn’t started twice', async () => {
    const m = await fresh()
    m.startMailLater(() => null)
    m.startMailLater(() => null)
    // One interval and one first look
    expect(vi.getTimerCount()).toBe(2)
  })

  it('doesn’t start a round while the last one is still sending', async () => {
    const m = await fresh()
    await m.schedule('a', mail, Date.now())
    const sending = held()
    m.startMailLater(() => null)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(sendMail).toHaveBeenCalledTimes(1)
    // The server takes its time: rounds come and go meanwhile
    await vi.advanceTimersByTimeAsync(5 * 30_000)
    expect(sendMail).toHaveBeenCalledTimes(1)
    sending.done()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(m.scheduledOf('a')).toEqual([])
  })

  it('goes on with the next round after one fails', async () => {
    const m = await fresh()
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValueOnce(new Error('connect ECONNREFUSED 203.0.113.5:587'))
    m.startMailLater(() => null)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(m.scheduledOf('a')[0].waiting).toMatch(/ECONNREFUSED/)
    sendMail.mockResolvedValueOnce('<id@example.com>')
    // Its next try is a minute later (at 70 s): the round at 60 s leaves it, the one at 90 s sends it
    await vi.advanceTimersByTimeAsync(50_000)
    expect(sendMail).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sendMail).toHaveBeenCalledTimes(2)
    expect(m.scheduledOf('a')).toEqual([])
  })

  it('tells the window when the list changed', async () => {
    const m = await fresh()
    await m.schedule('a', mail, Date.now())
    sendMail.mockResolvedValueOnce('<id@example.com>')
    m.startMailLater(() => window as never)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(window.webContents.send).toHaveBeenCalledWith('mail:changed', 'a')
  })

  it('passes on how far sending is, a few times a second, and always the end', async () => {
    const m = await fresh()
    m.startMailLater(() => window as never)
    progress(10, 100)
    vi.advanceTimersByTime(50)
    progress(20, 100)
    vi.advanceTimersByTime(150)
    progress(30, 100)
    progress(100, 100)
    expect(window.webContents.send.mock.calls).toEqual([
      ['mail:sendProgress', { sent: 10, total: 100 }],
      ['mail:sendProgress', { sent: 30, total: 100 }],
      ['mail:sendProgress', { sent: 100, total: 100 }]
    ])
    // The Dock or taskbar is cleared at the end
    expect(taskProgress).toHaveBeenLastCalledWith('mail-send', null, 100)
  })
})

describe('trying again', () => {
  let m: Later
  beforeEach(async () => void (m = await fresh()))

  it('waits 1, 2, 5, 10 and then 15 minutes between tries the server couldn’t be reached for', async () => {
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValue(new m.SendError('The server for sending didn’t answer', 'not-sent'))
    const waits: number[] = []
    for (let i = 0; i < 7; i++) {
      await m.sendDue()
      const { retryAt } = m.scheduledOf('a')[0]
      waits.push(((retryAt ?? 0) - Date.now()) / MINUTE)
      vi.setSystemTime(retryAt ?? 0)
    }
    expect(waits).toEqual([1, 2, 5, 10, 15, 15, 15])
    expect(sendMail).toHaveBeenCalledTimes(7)
  })

  it('tells the user once it’s an hour late, not before', async () => {
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValue(new m.SendError('The server for sending didn’t answer', 'not-sent'))
    const start = Date.now()
    while (Date.now() - start < 3 * 60 * MINUTE) {
      await m.sendDue()
      const late = Date.now() - start >= 60 * MINUTE
      expect(told.mock.calls.length, `at ${(Date.now() - start) / MINUTE} min`).toBe(late ? 1 : 0)
      vi.setSystemTime(m.scheduledOf('a')[0].retryAt ?? 0)
    }
    const [id, opts] = told.mock.calls[0]
    expect(id).toBe(`mail-later-${m.scheduledOf('a')[0].id}`)
    expect(opts).toEqual({
      title: '“Later” hasn’t been sent yet',
      body: 'The server for sending didn’t answer. Hubbub keeps trying; it’s in Scheduled.',
      tag: id,
      kind: 'Scheduled mail'
    })
  })

  it('shows the latest reason while it waits, without a stop', async () => {
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND smtp.example.com'))
    await m.sendDue()
    vi.setSystemTime(Date.now() + MINUTE)
    sendMail.mockRejectedValueOnce(new Error('HTTP 503 Service Unavailable'))
    await m.sendDue()
    expect(m.scheduledOf('a')[0]).toMatchObject({ error: undefined, waiting: 'HTTP 503 Service Unavailable' })
  })

  it('can be sent by hand before its next try', async () => {
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValueOnce(new m.SendError('The server for sending wasn’t found', 'not-sent'))
    await m.sendDue()
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await m.scheduledAction(m.scheduledOf('a')[0].id, 'send')
    expect(m.scheduledOf('a')).toEqual([])
  })

  it('starts over at a minute when the user sends it again after the server refused it', async () => {
    await m.schedule('a', mail, Date.now())
    sendMail.mockRejectedValue(new m.SendError('The server for sending didn’t answer', 'not-sent'))
    for (let i = 0; i < 4; i++) {
      await m.sendDue()
      vi.setSystemTime(m.scheduledOf('a')[0].retryAt ?? 0)
    }
    sendMail.mockRejectedValueOnce(new m.SendError('552 Message too big', 'refused'))
    await m.sendDue()
    const { id, error, retryAt } = m.scheduledOf('a')[0]
    expect(error).toBe('552 Message too big')
    expect(retryAt).toBeUndefined()
    await expect(m.scheduledAction(id, 'send')).rejects.toThrow()
    expect(m.scheduledOf('a')[0].retryAt).toBe(Date.now() + MINUTE)
  })

  it('names a message without a subject in its notification', async () => {
    await m.schedule('a', { ...mail, subject: '' }, Date.now())
    sendMail.mockRejectedValueOnce(new m.SendError('550 No such user', 'refused'))
    await m.sendDue()
    expect(told.mock.calls[0][1]).toMatchObject({
      title: '“No subject” couldn’t be sent',
      body: '550 No such user. It waits in Scheduled.'
    })
  })

  it('doesn’t send what isn’t due yet', async () => {
    await m.schedule('a', mail, Date.now() + 1)
    await m.sendDue()
    expect(sendMail).not.toHaveBeenCalled()
  })
})

describe('never twice', () => {
  let m: Later
  beforeEach(async () => void (m = await fresh()))

  it('marks a message as being handed over while it is, and not after', async () => {
    await m.schedule('a', mail, Date.now())
    const sending = held()
    const round = m.sendDue()
    await vi.advanceTimersByTimeAsync(0)
    expect(stored()[0].sending).toBe(Date.now())
    // Not something the window sees
    expect(m.scheduledOf('a')[0]).not.toHaveProperty('sending')
    sending.done(new m.SendError('The server for sending didn’t answer', 'not-sent'))
    await round
    expect(stored()[0].sending).toBeUndefined()
  })

  it('isn’t sent by the loop while it’s being sent by hand', async () => {
    await m.schedule('a', mail, Date.now())
    const sending = held()
    const byHand = m.scheduledAction(m.scheduledOf('a')[0].id, 'send')
    await m.sendDue()
    sending.done()
    await byHand
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it('isn’t sent by hand while the loop sends it', async () => {
    await m.schedule('a', mail, Date.now())
    const sending = held()
    const round = m.sendDue()
    await vi.advanceTimersByTimeAsync(0)
    const id = m.scheduledOf('a')[0].id
    await expect(m.scheduledAction(id, 'send')).rejects.toThrow('It’s being sent right now')
    await expect(m.scheduledAction(id, 'cancel')).rejects.toThrow('It’s being sent right now')
    sending.done()
    await round
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(m.scheduledOf('a')).toEqual([])
  })

  it('leaves one out that was taken back while the loop was busy with another', async () => {
    await m.schedule('a', { ...mail, subject: 'one' }, Date.now() - 2)
    await m.schedule('a', { ...mail, subject: 'two' }, Date.now() - 1)
    const sending = held()
    const round = m.sendDue()
    await vi.advanceTimersByTimeAsync(0)
    const two = m.scheduledOf('a').find((s) => s.subject === 'two')
    const back = await m.scheduledAction(two?.id ?? '', 'cancel')
    sending.done()
    await round
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(sendMail.mock.calls[0][1].subject).toBe('one')
    expect(back?.subject).toBe('two')
  })

  it('isn’t sent again by the loop when sending it by hand meanwhile may have sent it', async () => {
    await m.schedule('a', { ...mail, subject: 'one' }, Date.now() - 2)
    await m.schedule('a', { ...mail, subject: 'two' }, Date.now() - 1)
    const sending = held()
    const round = m.sendDue()
    await vi.advanceTimersByTimeAsync(0)
    // The user sends the second by hand while the loop is busy with the first; the connection is lost
    // just as the server had it
    const two = m.scheduledOf('a').find((s) => s.subject === 'two')?.id ?? ''
    sendMail.mockRejectedValueOnce(new m.SendError(`Lost: ${m.MAYBE_SENT}`, 'maybe-sent'))
    await expect(m.scheduledAction(two, 'send')).rejects.toThrow(m.MAYBE_SENT)
    sending.done()
    await round
    // The loop had it on its list from before: it must not hand it over again
    expect(sendMail.mock.calls.map((c) => c[1].subject)).toEqual(['one', 'two'])
    expect(m.scheduledOf('a')[0].error).toMatch(m.MAYBE_SENT)
  })

  it('doesn’t try again sooner when a try by hand failed while the loop was busy', async () => {
    await m.schedule('a', { ...mail, subject: 'one' }, Date.now() - 2)
    await m.schedule('a', { ...mail, subject: 'two' }, Date.now() - 1)
    const sending = held()
    const round = m.sendDue()
    await vi.advanceTimersByTimeAsync(0)
    const two = m.scheduledOf('a').find((s) => s.subject === 'two')?.id ?? ''
    sendMail.mockRejectedValueOnce(new m.SendError('The server for sending didn’t answer', 'not-sent'))
    await expect(m.scheduledAction(two, 'send')).rejects.toThrow()
    sending.done()
    await round
    expect(sendMail).toHaveBeenCalledTimes(2)
    expect(m.scheduledOf('a')[0].retryAt).toBe(Date.now() + MINUTE)
  })

  it('leaves the list quietly when it went out before Hubbub quit in the middle', async () => {
    await m.schedule('a', mail, Date.now() - 1000)
    files.set('mail-scheduled.json', [{ ...stored()[0], sending: Date.now() - 5000 }])
    inSent.add((stored()[0].mail as { messageId: string }).messageId)
    // Started again
    m = await fresh()
    await m.sendDue()
    expect(sendMail).not.toHaveBeenCalled()
    expect(m.scheduledOf('a')).toEqual([])
    expect(told).not.toHaveBeenCalled()
  })

  it('waits for the user when Hubbub quit in the middle, and says so', async () => {
    await m.schedule('a', mail, Date.now() - 1000)
    files.set('mail-scheduled.json', [{ ...stored()[0], sending: Date.now() - 5000 }])
    m = await fresh()
    await m.sendDue()
    expect(told).toHaveBeenCalledTimes(1)
    expect(told.mock.calls[0][1].title).toBe('“Later” couldn’t be sent')
    // Not again by itself, however long it waits
    vi.setSystemTime(Date.now() + 24 * 60 * MINUTE)
    await m.sendDue()
    expect(sendMail).not.toHaveBeenCalled()
  })
})

describe('taking a message back', () => {
  let m: Later
  beforeEach(async () => void (m = await fresh()))

  it('gives it back as it was written, attachments and all, and takes it off the list', async () => {
    m.startMailLater(() => window as never)
    await m.schedule('a', mail, Date.now() + MINUTE)
    const back = await m.scheduledAction(m.scheduledOf('a')[0].id, 'cancel')
    expect(back).toMatchObject({ subject: 'Later', to: mail.to, cc: mail.cc, bcc: mail.bcc, text: 'Hi' })
    expect(back?.attachments).toEqual([
      { kind: 'file', name: 'a.txt', type: 'text/plain', data: new Uint8Array([104, 105]) }
    ])
    expect(m.scheduledOf('a')).toEqual([])
    expect(window.webContents.send).toHaveBeenCalledWith('mail:changed', 'a')
  })

  it('says so when it isn’t waiting any more', async () => {
    await expect(m.scheduledAction('gone', 'cancel')).rejects.toThrow('The message isn’t waiting any more')
    await expect(m.scheduledAction('gone', 'send')).rejects.toThrow('The message isn’t waiting any more')
  })
})

describe('snoozing', () => {
  let m: Later
  beforeEach(async () => {
    m = await fresh()
    box('INBOX').push({ uid: 1, messageId: '<one@x>' }, { uid: 2, messageId: '<two@x>' }, { uid: 3 })
  })
  const snoozed = (): unknown => files.get('mail-snoozed.json')

  it('moves messages to Snoozed and remembers where they came from and when they come back', async () => {
    const until = Date.now() + 60 * MINUTE
    await m.snooze('a', 'INBOX', [1, 2, 3], until)
    expect(box('INBOX')).toEqual([])
    expect(box('Snoozed').map((x) => x.messageId)).toEqual(['<one@x>', '<two@x>', undefined])
    // One without a Message-ID can't be found again: it isn't remembered
    expect(snoozed()).toEqual([
      { accountId: 'a', messageId: '<one@x>', folder: 'INBOX', until },
      { accountId: 'a', messageId: '<two@x>', folder: 'INBOX', until }
    ])
    const uids = await m.snoozedOf('a')
    expect(Object.values(uids)).toEqual([until, until])
    expect(await m.snoozedOf('b')).toEqual({})
  })

  it('snoozing one again changes when it comes back', async () => {
    await m.snooze('a', 'INBOX', [1], Date.now() + MINUTE)
    box('Archive').push({ uid: 9, messageId: '<one@x>' })
    await m.snooze('a', 'Archive', [9], Date.now() + 2 * MINUTE)
    expect(snoozed()).toEqual([
      { accountId: 'a', messageId: '<one@x>', folder: 'Archive', until: Date.now() + 2 * MINUTE }
    ])
  })

  it('refuses to snooze what is in Snoozed already', async () => {
    await expect(m.snooze('a', 'Snoozed', [1], Date.now())).rejects.toThrow('These are snoozed already')
  })

  it('brings them back to their folder, unread, when their time comes', async () => {
    await m.snooze('a', 'INBOX', [1, 2], Date.now() + MINUTE)
    m.startMailLater(() => window as never)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(box('Snoozed')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(60_000)
    const back = box('INBOX').filter((x) => x.messageId)
    expect(back.map((x) => x.messageId)).toEqual(['<one@x>', '<two@x>'])
    expect(box('Snoozed')).toEqual([])
    expect(flags).toEqual([{ folder: 'INBOX', uids: back.map((x) => x.uid), change: { remove: ['\\Seen'] } }])
    expect(snoozed()).toEqual([])
    expect(window.webContents.send).toHaveBeenCalledWith('mail:changed', 'a')
  })

  it('forgets the snoozes of an account whose mail server is gone', async () => {
    await m.snooze('a', 'INBOX', [1], Date.now())
    accounts.delete('a')
    m.startMailLater(() => null)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(snoozed()).toEqual([])
    expect(box('Snoozed')).toHaveLength(1)
  })

  it('brings one back early by hand, and one snoozed elsewhere to the inbox', async () => {
    box('Archive').push({ uid: 7, messageId: '<arch@x>' })
    await m.snooze('a', 'Archive', [7], Date.now() + 60 * MINUTE)
    // Snoozed by another app: Hubbub doesn't know where it came from
    box('Snoozed').push({ uid: 50, messageId: '<other@x>' })
    const uids = box('Snoozed').map((x) => x.uid)
    await m.unsnooze('a', uids)
    expect(box('Archive').map((x) => x.messageId)).toEqual(['<arch@x>'])
    expect(box('INBOX').map((x) => x.messageId)).toContain('<other@x>')
    expect(box('Snoozed')).toEqual([])
    expect(snoozed()).toEqual([])
  })

  it('does nothing without a Snoozed folder', async () => {
    hasSnoozed.now = false
    await m.unsnooze('a', [1])
    expect(await m.snoozedOf('a')).toEqual({})
    expect(box('INBOX')).toHaveLength(3)
  })
})
