import { describe, expect, it } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import {
  addKept,
  keepDays,
  keptThread,
  matchesKept,
  mergeKept,
  messageGone,
  offlineLimits,
  original,
  pendingMoves,
  placeFlagChange,
  projectFolder,
  projectInto,
  searchKept,
  unreadWithPending,
  withoutMoves,
  withPending,
  sameMessages
} from './mail-offline'
import { mailKey } from './mail-threads'
import { addChange, type PendingChange } from './offline-queue'
import type { MailQuery } from '@shared/mail'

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

const folder = (id: string, unread = 0): MailFolder =>
  ({ id, account: 'a', path: id, delimiter: '/', unread, selectable: true }) as MailFolder

let seq = 0
const move = (messages: MailSummary[], to: MailFolder): PendingChange => ({
  id: `move${++seq}`,
  target: `mail:${messages.map(mailKey).join(',')}`,
  kind: 'mail.move',
  op: 'move',
  at: seq,
  label: 'Moved',
  data: { backend: 'imap', messages, to }
})

describe('moves made offline', () => {
  const archive = folder('Archive', 2)
  const inbox = folder('INBOX', 3)

  it('show in the folder they were moved to at once, with a stand-in id', () => {
    const a = msg('7', 1)
    const there = msg('7', 2, { folder: 'Archive', seen: true })
    const pending = [move([a], archive)]
    expect(ids(projectFolder(inbox, [a, msg('8', 3)], pending))).toEqual(['8'])
    const shown = projectFolder(archive, [there], pending)
    // The Archive's own message 7 and the one moved there are different messages
    expect(shown.map((m) => m.id)).toEqual(['offline:INBOX:7', '7'])
    expect(shown[0].movedFrom).toEqual({ folder: 'INBOX', id: '7' })
    expect(original(shown[0])).toEqual(a)
  })

  it('show flags changed after the move', () => {
    const a = msg('7', 1)
    const flags: PendingChange = { ...pending('mail.flags', [a], { flagged: true }), id: 'f' }
    expect(projectFolder(archive, [], [move([a], archive), flags])[0].flagged).toBe(true)
  })

  it('count as read and unread in both folders', () => {
    const unread = msg('1', 1)
    const read = msg('2', 1, { seen: true })
    const pending = [move([unread, read], archive)]
    expect(unreadWithPending(inbox, pending)).toBe(2)
    expect(unreadWithPending(archive, pending)).toBe(3)
    const opened = [
      ...pending,
      pending_('mail.flags', [projectInto(unread, archive)].map(original), { seen: true })
    ]
    expect(unreadWithPending(inbox, opened)).toBe(2)
    expect(unreadWithPending(archive, opened)).toBe(2)
    expect(unreadWithPending(inbox, [pending_('mail.remove', [unread])])).toBe(2)
  })

  it('are found by the messages they wait for, and taken back message by message', () => {
    const a = msg('1', 1)
    const b = msg('2', 1)
    const m = move([a, b], archive)
    const other = pending_('mail.flags', [msg('3', 1)], { seen: true })
    const queue = [m, other]
    expect([...pendingMoves(queue).keys()]).toEqual([mailKey(a), mailKey(b)])
    const less = withoutMoves(queue, new Set([mailKey(a)]))
    expect(less).toHaveLength(2)
    expect((less[0].data as { messages: MailSummary[] }).messages).toEqual([b])
    expect(less[0].target).toBe(`mail:${mailKey(b)}`)
    // Undoing the whole move leaves nothing of it
    expect(withoutMoves(queue, new Set([mailKey(a), mailKey(b)]))).toEqual([other])
  })

  it('come after a flag change to the messages they move', () => {
    const a = msg('1', 1)
    const c = msg('3', 1)
    const m = move([a], archive)
    const flag: PendingChange = {
      ...pending_('mail.flags', [a, c], { flagged: true }),
      id: 'flag'
    }
    let n = 0
    const out = placeFlagChange(
      [m],
      flag,
      (q, next) => addChange(q, next),
      () => `new${++n}`
    )
    expect(out.map((x) => x.kind)).toEqual(['mail.flags', 'mail.move', 'mail.flags'])
    expect((out[0].data as { messages: MailSummary[] }).messages).toEqual([a])
    expect((out[2].data as { messages: MailSummary[] }).messages).toEqual([c])
  })
})

/** A change of its own id */
function pending_(kind: string, messages: MailSummary[], change?: Record<string, boolean>): PendingChange {
  return { ...pending(kind, messages, change), id: `${kind}${++seq}` }
}

describe('searching kept mail', () => {
  const q = (extra: Partial<MailQuery>): MailQuery => ({ text: [], ...extra })
  const anna = msg('1', 2, {
    subject: 'Quarterly audit findings',
    from: [{ name: 'Anna Berg', email: 'anna@example.test' }],
    to: [{ email: 'me@example.test' }]
  })
  const bo = msg('2', 1, { subject: 'Lunch', from: [{ email: 'bo@example.test' }], flagged: true })

  it('looks for free words in the sender, recipients, subject and text', () => {
    expect(matchesKept(anna, q({ text: ['anna', 'audit'] }))).toBe(true)
    expect(matchesKept(anna, q({ text: ['budget'] }))).toBe(false)
    expect(matchesKept(anna, q({ text: ['budget'] }), ['budget'])).toBe(true)
    expect(matchesKept(anna, q({ text: ['ME@EXAMPLE'] }))).toBe(true)
  })

  it('takes the narrower words as the server would', () => {
    expect(matchesKept(anna, q({ from: 'berg' }))).toBe(true)
    expect(matchesKept(anna, q({ subject: 'lunch' }))).toBe(false)
    expect(matchesKept(anna, q({ body: 'budget' }), [])).toBe(false)
    expect(matchesKept(bo, q({ starred: true, unread: true }))).toBe(true)
    expect(matchesKept(bo, q({ before: bo.date }))).toBe(false)
  })

  it('lists what it finds newest first, with the words found in the texts', () => {
    const found = { [mailKey(anna)]: ['lunch'] }
    expect(ids(searchKept([anna, bo], q({ text: ['lunch'] }), found))).toEqual(['2', '1'])
  })

  it('finds a label by its keyword or by its name with spaces', () => {
    const labelled = msg('3', 3, { labels: ['Project_Y'] })
    expect(matchesKept(labelled, q({ label: 'Project_Y' }))).toBe(true)
    expect(matchesKept(labelled, q({ label: 'project y' }))).toBe(true)
    expect(matchesKept(labelled, q({ label: 'Project' }))).toBe(false)
  })
})

describe('how much is kept', () => {
  it('in days, and the room it may take', () => {
    expect(keepDays(undefined)).toBe(30)
    expect(keepDays('all')).toBe(Infinity)
    expect(keepDays('off')).toBe(0)
    expect(offlineLimits(30)['mail-body']).toBe(200 * 1024 * 1024)
    expect(offlineLimits(90)['mail-body']).toBeGreaterThan(offlineLimits(30)['mail-body'])
    expect(offlineLimits('all')['mail-file']).toBeGreaterThan(offlineLimits(90)['mail-file'])
    expect(offlineLimits('off')['mail-list']).toBe(0)
  })

  it('keeps everything with All', () => {
    const old = [msg('recent', 1), ...Array.from({ length: 60 }, (_, i) => msg(`m${i}`, 400 + i))]
    expect(mergeKept([], old, true, NOW, keepDays('all'))).toHaveLength(61)
  })
})

describe('sameMessages', () => {
  const msg = (id: string, messageId?: string, folder = 'INBOX'): MailSummary =>
    ({ id, folder, account: 'a', ...(messageId ? { messageId } : {}) }) as MailSummary
  /** A folder as the server has it now: Message-ID → UIDs */
  const server =
    (now: Record<string, Record<string, string[]>>) =>
    (folder: string, ids: string[]): Promise<string[]> =>
      Promise.resolve(ids.flatMap((id) => now[folder]?.[id] ?? []))

  it('takes messages still there under their numbers as they are', async () => {
    const ms = [msg('5', '<a>'), msg('6', '<b>')]
    expect(await sameMessages(ms, server({ INBOX: { '<a>': ['5'], '<b>': ['6'] } }), true)).toEqual(ms)
  })
  it('never lands on another message that has the number now', async () => {
    // The folder was made again: 5 is someone else's mail now, and ours has 12
    const now = server({ INBOX: { '<a>': ['12'], '<other>': ['5'] } })
    expect(await sameMessages([msg('5', '<a>')], now, true)).toEqual([msg('12', '<a>')])
  })
  it('leaves out messages that are gone', async () => {
    const now = server({ INBOX: { '<b>': ['6'] } })
    expect(await sameMessages([msg('5', '<a>'), msg('6', '<b>')], now, true)).toEqual([msg('6', '<b>')])
    expect(await sameMessages([msg('5', '<a>')], server({}), true)).toEqual([])
  })
  it('keeps to the copy that was meant when a Message-ID is there twice', async () => {
    const now = server({ INBOX: { '<a>': ['5', '9'] } })
    expect(await sameMessages([msg('5', '<a>')], now, true)).toEqual([msg('5', '<a>')])
  })
  it('doesn’t move or delete a message it can’t tell apart, but still flags it', async () => {
    const now = server({ INBOX: { '<a>': ['5'] } })
    const ms = [msg('5', '<a>'), msg('7')]
    expect(await sameMessages(ms, now, true)).toEqual([msg('5', '<a>')])
    expect((await sameMessages(ms, now, false)).map((m) => m.id).sort()).toEqual(['5', '7'])
  })
  it('looks in each message’s own folder', async () => {
    const now = server({ INBOX: { '<a>': ['5'] }, Team: { '<b>': ['3'] } })
    const ms = [msg('5', '<a>'), msg('5', '<b>', 'Team')]
    expect(await sameMessages(ms, now, true)).toEqual([msg('5', '<a>'), msg('3', '<b>', 'Team')])
  })
})
