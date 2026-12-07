import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutgoingMail } from '@shared/mail'
import type { PreparedMail } from './mail-send'

const kept = new Map<string, unknown>()
vi.mock('./offline', () => ({
  offlineGet: (_a: string, _k: string, key: string) => structuredClone(kept.get(key) ?? null),
  offlinePut: (_a: string, _k: string, key: string, value: unknown) => {
    kept.set(key, structuredClone(value))
    return true
  },
  offlineRemove: (_a: string, _k: string, key: string) => void kept.delete(key)
}))
vi.mock('./mail-parse', () => ({}))
vi.mock('./mail-protect', () => ({}))

const inSent = new Set<string>()
const deliver =
  vi.fn<(p: PreparedMail, delivered?: (left: PreparedMail['deliveries']) => void) => Promise<void>>()
vi.mock('./mail-send', () => ({
  prepareMail: (): Promise<PreparedMail> =>
    Promise.resolve({
      from: 'anna@example.com',
      messageId: '<one@example.com>',
      deliveries: [
        { to: ['ben@example.com'], raw: Buffer.from('a') },
        { to: ['carl@example.com'], raw: Buffer.from('b') }
      ],
      sentCopy: Buffer.from('c')
    }),
  deliverPrepared: (
    _accountId: string,
    p: PreparedMail,
    delivered?: (left: PreparedMail['deliveries']) => void
  ) => deliver(p, delivered),
  sentAlready: (_accountId: string, id?: string) => Promise.resolve(inSent.has(id ?? ''))
}))

const { outboxKeep, outboxSend } = await import('./mail-offline')
const { SendError } = await import('./mail-send-errors')

describe('sending from the Outbox', () => {
  beforeEach(async () => {
    kept.clear()
    inSent.clear()
    deliver.mockReset()
    await outboxKeep('a', 'm1', {} as OutgoingMail)
  })

  it('leaves the Outbox once sent', async () => {
    deliver.mockResolvedValueOnce()
    await outboxSend('a', 'm1')
    expect(kept.has('m1')).toBe(false)
  })

  it('stays to be tried again when nothing was handed over, without those who have it', async () => {
    deliver.mockImplementationOnce((p, delivered) => {
      delivered?.(p.deliveries.slice(1))
      return Promise.reject(new SendError('The server for sending wasn’t found', 'not-sent'))
    })
    await expect(outboxSend('a', 'm1')).rejects.toThrow(/wasn’t found/)
    deliver.mockResolvedValueOnce()
    await outboxSend('a', 'm1')
    expect(deliver.mock.calls[1][0].deliveries.map((d) => d.to)).toEqual([['carl@example.com']])
    expect(kept.has('m1')).toBe(false)
  })

  it('counts as sent when it’s in Sent after a try without an answer', async () => {
    deliver.mockImplementationOnce(() => {
      inSent.add('<one@example.com>')
      return Promise.reject(new SendError('Lost: it may have been sent already', 'maybe-sent'))
    })
    await outboxSend('a', 'm1')
    expect(kept.has('m1')).toBe(false)
  })

  it('isn’t sent again by itself after Hubbub quit in the middle: the user decides, then it goes', async () => {
    // Quit while handing it over: the mark is still there
    deliver.mockImplementationOnce(() => new Promise(() => undefined))
    void outboxSend('a', 'm1')
    await Promise.resolve()
    expect((kept.get('m1') as { handing?: boolean }).handing).toBe(true)
    deliver.mockReset()
    await expect(outboxSend('a', 'm1')).rejects.toThrow(/may have been sent already/)
    expect(deliver).not.toHaveBeenCalled()
    deliver.mockResolvedValueOnce()
    await outboxSend('a', 'm1')
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(kept.has('m1')).toBe(false)
  })
})
