import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutgoingMail } from '@shared/mail'

const files = new Map<string, unknown>()
vi.mock('./storage', () => ({
  readJson: (name: string, fallback: unknown) => structuredClone(files.get(name) ?? fallback),
  writeJson: (name: string, value: unknown) => void files.set(name, structuredClone(value))
}))
vi.mock('./imap', () => ({ getImapSettings: () => ({ smtp: { host: 'smtp.example.com' } }) }))
vi.mock('./mail-imap', () => ({}))
vi.mock('./task-progress', () => ({ setTaskProgress: () => undefined }))

const sendMail = vi.fn<(accountId: string, mail: OutgoingMail) => Promise<string>>()
vi.mock('./mail-send', () => ({
  sendMail: (accountId: string, mail: OutgoingMail) => sendMail(accountId, mail),
  settle: (_accountId: string, mail: OutgoingMail) => Promise.resolve(mail),
  onSendProgress: () => undefined
}))

const { schedule, scheduledAction, scheduledOf } = await import('./mail-later')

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

describe('a message to send later', () => {
  beforeEach(() => {
    files.clear()
    sendMail.mockReset()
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
})
