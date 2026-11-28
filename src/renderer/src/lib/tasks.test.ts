import { describe, expect, it } from 'vitest'
import { completeTaskIcs, newTaskIcs, parseTasks, sortTasks } from './tasks'

const report = (...items: string[]): string =>
  `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${items
    .map(
      (ics, i) =>
        `<d:response><d:href>/l/t${i}.ics</d:href><d:propstat><d:prop><c:calendar-data>${ics
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')}</c:calendar-data></d:prop></d:propstat></d:response>`
    )
    .join('')}</d:multistatus>`

describe('tasks', () => {
  it('writes a task Nextcloud Tasks reads back, and leaves finished ones out', () => {
    const day = new Date(2026, 10, 30).getTime()
    const open = newTaskIcs(
      {
        title: 'Send the slides',
        description: 'From the chat',
        dueDay: day,
        url: 'https://x/call/a#message_5'
      },
      'u1'
    )
    const done = completeTaskIcs(newTaskIcs({ title: 'Old one' }, 'u2'), true)
    const tasks = parseTasks(report(open, done), '/l/')
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toMatchObject({
      href: '/l/t0.ics',
      uid: 'u1',
      title: 'Send the slides',
      description: 'From the chat',
      due: day,
      dueAllDay: true,
      url: 'https://x/call/a#message_5'
    })
    expect(done).toContain('STATUS:COMPLETED')
    expect(done).toContain('PERCENT-COMPLETE:100')
    expect(completeTaskIcs(done, false)).not.toContain('COMPLETED:')
  })

  it('puts overdue and due tasks first, undated last', () => {
    const t = (title: string, due?: number, priority = 0) => ({
      href: title,
      listHref: '',
      uid: title,
      title,
      due,
      priority
    })
    expect(sortTasks([t('c'), t('b', 20), t('a', 10), t('d', undefined, 1)]).map((x) => x.title)).toEqual([
      'a',
      'b',
      'd',
      'c'
    ])
  })
})
