import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutgoingMail } from '@shared/mail'

const files = new Map<string, unknown>()
vi.mock('./storage', () => ({
  readJson: (name: string, fallback: unknown) => structuredClone(files.get(name) ?? fallback),
  writeJson: (name: string, value: unknown) => void files.set(name, structuredClone(value))
}))
vi.mock('./imap', () => ({ getImapSettings: () => ({ smtp: { host: 'smtp.example.com' } }) }))
vi.mock('./mail-imap', () => ({}))
const online = { now: true }
vi.mock('electron', () => ({ net: { isOnline: () => online.now } }))
const told = vi.fn<(id: string, opts: { title: string; body?: string }) => Promise<unknown>>(() =>
  Promise.resolve({ shown: true })
)
vi.mock('./notify', () => ({
  showNotification: (id: string, opts: { title: string; body?: string }) => told(id, opts)
}))
vi.mock('./task-progress', () => ({ setTaskProgress: () => undefined }))

const inSent = new Set<string>()
const sendMail = vi.fn<(accountId: string, mail: OutgoingMail) => Promise<string>>()
vi.mock('./mail-send', () => ({
  sendMail: (accountId: string, mail: OutgoingMail) => sendMail(accountId, mail),
  settle: (_accountId: string, mail: OutgoingMail) => Promise.resolve({ ...mail }),
  sentAlready: (_accountId: string, messageId?: string) => Promise.resolve(inSent.has(messageId ?? '')),
  onSendProgress: () => undefined
}))

const { forgetLaterOf, schedule, scheduledAction, scheduledOf, sendDue } = await import('./mail-later')
const { SendError } = await import('./mail-send-errors')

const mail: OutgoingMail = {
  from: { email: 'anna@example.com' },
  to: [{ email: 'ben@example.com' }],
  cc: [],
  bcc: [],
  subject: 'Later',
  text: 'Hi',
  attachments: []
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

describe('an added mail account removed', () => {
  beforeEach(() => files.clear())

  it('forgets its messages to send later and its snoozes, not the others’', async () => {
    await schedule('added-aaaaaaaaaaaa', mail, Date.now() + 60_000)
    await schedule('b', mail, Date.now() + 60_000)
    files.set('mail-snoozed.json', [
      { accountId: 'added-aaaaaaaaaaaa', messageId: '<1@x>', folder: 'INBOX', until: 1 },
      { accountId: 'b', messageId: '<2@x>', folder: 'INBOX', until: 1 }
    ])
    forgetLaterOf('added-aaaaaaaaaaaa')
    expect(scheduledOf('added-aaaaaaaaaaaa')).toEqual([])
    expect(scheduledOf('b')).toHaveLength(1)
    expect(files.get('mail-snoozed.json')).toEqual([
      { accountId: 'b', messageId: '<2@x>', folder: 'INBOX', until: 1 }
    ])
    // Nothing of its: nothing written
    files.delete('mail-scheduled.json')
    forgetLaterOf('added-aaaaaaaaaaaa')
    expect(files.has('mail-scheduled.json')).toBe(false)
  })
})

describe('a message to send later', () => {
  beforeEach(() => {
    files.clear()
    sendMail.mockReset()
    told.mockClear()
    inSent.clear()
    online.now = true
    vi.useRealTimers()
  })

  it('goes out once, though it’s sent twice at the same moment', async () => {
    await schedule('a', mail, Date.now() + 60_000)
    const { id } = scheduledOf('a')[0]
    const sending = held()
    const first = scheduledAction(id, 'send')
    await expect(scheduledAction(id, 'send')).rejects.toThrow(/being sent/)
    sending.done()
    await first
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(scheduledOf('a')).toEqual([])
  })

  it('can’t be taken back while it’s going out', async () => {
    await schedule('a', mail, Date.now() + 60_000)
    const { id } = scheduledOf('a')[0]
    const sending = held()
    const first = scheduledAction(id, 'send')
    await expect(scheduledAction(id, 'cancel')).rejects.toThrow(/being sent/)
    sending.done()
    await first
    expect(scheduledOf('a')).toEqual([])
  })

  it('can be sent again after a failed try', async () => {
    await schedule('a', mail, Date.now() + 60_000)
    const { id } = scheduledOf('a')[0]
    sendMail.mockRejectedValueOnce(new Error('The server for sending refused a recipient'))
    await expect(scheduledAction(id, 'send')).rejects.toThrow(/refused/)
    expect(scheduledOf('a')[0].error).toMatch(/refused/)
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await scheduledAction(id, 'send')
    expect(scheduledOf('a')).toEqual([])
  })

  it('is tried again by itself when the server can’t be reached at its time, and goes when it can', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-07T08:00:00Z'))
    await schedule('a', mail, Date.now())
    // The computer just woke up: the name isn't found yet
    sendMail.mockRejectedValueOnce(new SendError('The server for sending wasn’t found', 'not-sent'))
    await sendDue()
    const waiting = scheduledOf('a')[0]
    expect(waiting.error).toBeUndefined()
    expect(waiting.waiting).toMatch(/wasn’t found/)
    expect(waiting.retryAt).toBe(Date.now() + 60_000)
    expect(told).not.toHaveBeenCalled()
    // Not before its next try
    await sendDue()
    expect(sendMail).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 61_000)
    sendMail.mockRejectedValueOnce(new Error('connect ETIMEDOUT 203.0.113.5:587'))
    await sendDue()
    expect(scheduledOf('a')[0].retryAt).toBe(Date.now() + 2 * 60_000)
    vi.setSystemTime(Date.now() + 121_000)
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await sendDue()
    expect(sendMail).toHaveBeenCalledTimes(3)
    expect(scheduledOf('a')).toEqual([])
  })

  it('isn’t tried at all without a network', async () => {
    await schedule('a', mail, Date.now() - 1000)
    online.now = false
    await sendDue()
    expect(sendMail).not.toHaveBeenCalled()
    expect(scheduledOf('a')[0].waiting).toBeUndefined()
  })

  it('stops with the reason and a notification when the server refuses it', async () => {
    await schedule('a', mail, Date.now() - 1000)
    sendMail.mockRejectedValueOnce(new SendError('550 No such user here', 'refused'))
    await sendDue()
    const stopped = scheduledOf('a')[0]
    expect(stopped.error).toMatch(/No such user/)
    expect(stopped.waiting).toBeUndefined()
    expect(told).toHaveBeenCalledTimes(1)
    expect(told.mock.calls[0][1].title).toMatch(/“Later” couldn’t be sent/)
    // It waits for the user from here
    await sendDue()
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it('says once that a message is an hour late while it keeps trying', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-07T08:00:00Z'))
    await schedule('a', mail, Date.now())
    sendMail.mockRejectedValue(new SendError('The server for sending didn’t answer', 'not-sent'))
    for (let i = 0; i < 12; i++) {
      await sendDue()
      vi.setSystemTime(Date.now() + 16 * 60_000)
    }
    expect(sendMail.mock.calls.length).toBeGreaterThan(5)
    expect(told).toHaveBeenCalledTimes(1)
    expect(told.mock.calls[0][1].title).toMatch(/hasn’t been sent yet/)
    expect(scheduledOf('a')[0].error).toBeUndefined()
  })

  it('picks up a message an older version left stopped for want of a connection', async () => {
    await schedule('a', mail, Date.now() - 1000)
    const list = files.get('mail-scheduled.json') as { error?: string }[]
    files.set('mail-scheduled.json', [{ ...list[0], error: 'getaddrinfo ENOTFOUND smtp.example.com' }])
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await sendDue()
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(scheduledOf('a')).toEqual([])
  })

  it('keeps one Message-ID for every try', async () => {
    await schedule('a', mail, Date.now() - 1000)
    sendMail.mockRejectedValueOnce(new SendError('The server for sending wasn’t found', 'not-sent'))
    await sendDue()
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await scheduledAction(scheduledOf('a')[0].id, 'send')
    const ids = sendMail.mock.calls.map((c) => c[1].messageId)
    expect(ids[0]).toMatch(/^<[\w-]+@example\.com>$/)
    expect(ids[1]).toBe(ids[0])
  })

  it('isn’t sent again by itself when the server went quiet just as it had the message', async () => {
    await schedule('a', mail, Date.now() - 1000)
    sendMail.mockRejectedValueOnce(new SendError('Lost: it may have been sent already', 'maybe-sent'))
    await sendDue()
    const stopped = scheduledOf('a')[0]
    expect(stopped.error).toMatch(/may have been sent already/)
    expect(told).toHaveBeenCalledTimes(1)
    await sendDue()
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it('counts as sent when it’s in Sent after such a try', async () => {
    await schedule('a', mail, Date.now() - 1000)
    sendMail.mockImplementationOnce((_a, m) => {
      inSent.add(m.messageId ?? '')
      return Promise.reject(new SendError('Lost: it may have been sent already', 'maybe-sent'))
    })
    await sendDue()
    expect(scheduledOf('a')).toEqual([])
    expect(told).not.toHaveBeenCalled()
  })

  it('isn’t sent again by itself after Hubbub quit in the middle of sending it', async () => {
    await schedule('a', mail, Date.now() - 1000)
    const list = files.get('mail-scheduled.json') as object[]
    files.set('mail-scheduled.json', [{ ...list[0], sending: Date.now() - 5000 }])
    await sendDue()
    expect(sendMail).not.toHaveBeenCalled()
    expect(scheduledOf('a')[0].error).toMatch(/quit while this message was being sent/)
    // The user looked, and sends it: now it goes
    sendMail.mockResolvedValueOnce('<id@example.com>')
    await scheduledAction(scheduledOf('a')[0].id, 'send')
    expect(scheduledOf('a')).toEqual([])
  })
})
