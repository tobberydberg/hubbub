import { describe, expect, it } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import { addKept, keptThread, mergeKept, messageGone, unreadWithPending, withPending } from './mail-offline'
import type { PendingChange } from './offline-queue'

const DAY = 86_400_000
const NOW = 100 * DAY

const msg = (id: string, daysAgo: number, extra: Partial<MailSummary> = {}): MailSummary => ({
  id,
  folder: 'INBOX',
  account: 'a',
  subject: id,
  from: [],
  to: [],
  cc: [],
  date: NOW - daysAgo * DAY,
  seen: false,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  ...extra
})

const pending = (kind: string, messages: MailSummary[], change?: Record<string, boolean>): PendingChange => ({
  id: kind,
  target: 'mail:x',
  kind,
  op: kind === 'mail.flags' ? 'flag' : 'move',
  at: 0,
  label: '',
  data: { backend: 'imap', messages, ...(change ? { change } : {}) }
})

const ids = (ms: MailSummary[]): string[] => ms.map((m) => m.id)

describe('mergeKept', () => {
  it('takes the page for its stretch and keeps older messages', () => {
    const kept = [msg('new-gone', 1), msg('mid', 3), msg('old', 10)]
    const page = [msg('newest', 0), msg('mid', 3, { seen: true })]
    const merged = mergeKept(kept, page, false, NOW)
    expect(ids(merged)).toEqual(['newest', 'mid', 'old'])
    expect(merged[1].seen).toBe(true)
  })

  it('drops everything not in a complete folder', () => {
    expect(ids(mergeKept([msg('old', 10)], [msg('new', 1)], true, NOW))).toEqual(['new'])
  })

  it('keeps 30 days, and the newest 50 however old', () => {
    const old = Array.from({ length: 60 }, (_, i) => msg(`m${i}`, 40 + i))
    const merged = mergeKept([], [msg('recent', 2), ...old], true, NOW)
    expect(merged).toHaveLength(50)
    expect(merged[0].id).toBe('recent')
  })

  it('adds a later page to what’s kept', () => {
    expect(ids(addKept([msg('a', 1), msg('b', 2)], [msg('c', 3), msg('b', 2)], NOW))).toEqual(['a', 'b', 'c'])
  })
})

describe('withPending', () => {
  it('applies flags, and takes moved and deleted messages away', () => {
    const list = [msg('1', 1), msg('2', 2), msg('3', 3)]
    const out = withPending(list, [
      pending('mail.flags', [list[0]], { seen: true, flagged: true }),
      pending('mail.move', [list[1]]),
      pending('mail.remove', [list[2]])
    ])
    expect(ids(out)).toEqual(['1'])
    expect(out[0]).toMatchObject({ seen: true, flagged: true })
    // The kept list itself isn't changed
    expect(list[0].seen).toBe(false)
  })

  it('counts a folder’s unread as the changes waiting make it', () => {
    const folder = { id: 'INBOX', account: 'a', unread: 5 } as MailFolder
    const a = msg('a', 1)
    const b = msg('b', 1, { seen: true })
    const elsewhere = msg('c', 1, { folder: 'Archive' })
    expect(
      unreadWithPending(folder, [
        pending('mail.flags', [a, elsewhere], { seen: true }),
        pending('mail.flags', [b], { seen: false })
      ])
    ).toBe(5)
    expect(unreadWithPending(folder, [pending('mail.flags', [a], { seen: true })])).toBe(4)
  })
})

describe('keptThread', () => {
  it('finds a conversation by its root and by the messages it refers to', () => {
    const first = msg('1', 3, { messageId: '<1@x>', threadRoot: '<1@x>' })
    const reply = msg('2', 2, { messageId: '<2@x>', inReplyTo: '<1@x>', references: ['<1@x>'] })
    const other = msg('3', 1, { messageId: '<3@x>' })
    expect(ids(keptThread(reply, [other, reply, first]))).toEqual(['1', '2'])
    expect(ids(keptThread(other, []))).toEqual(['3'])
  })
})

describe('messageGone', () => {
  it('knows a message gone from the server', () => {
    expect(messageGone(new Error('The message isn’t there any more'))).toBe(true)
    expect(
      messageGone(
        Object.assign(new Error('Nextcloud Mail isn’t available on this server, or the message is gone'), {
          status: 404
        })
      )
    ).toBe(true)
    expect(messageGone(new Error('The user name or password was not accepted'))).toBe(false)
  })
})
