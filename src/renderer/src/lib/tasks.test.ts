import { describe, expect, it } from 'vitest'
import {
  completeTaskIcs,
  editTaskIcs,
  inView,
  manualOrder,
  newTaskIcs,
  overdue,
  parseQuickAdd,
  parseTasks,
  priorityLevel,
  sortTasks,
  sortTasksBy,
  subtasksOf,
  tasksAsEvents,
  taskTree,
  type Task
} from './tasks'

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

describe('tasks as Nextcloud Tasks keeps them', () => {
  const at = (y: number, m: number, d: number, h = 0, min = 0): number =>
    new Date(y, m - 1, d, h, min).getTime()

  it('writes and reads back dates, priority, tags, a parent and the order by hand', () => {
    const ics = newTaskIcs(
      {
        title: 'Draft the plan',
        start: at(2026, 12, 3),
        startAllDay: true,
        due: at(2026, 12, 4, 15, 30),
        priority: 1,
        categories: ['work', 'q1'],
        parentUid: 'parent-1',
        sortOrder: 7
      },
      'child-1'
    )
    // A start day with a due time becomes a time too
    expect(ics).not.toContain('DTSTART;VALUE=DATE')
    expect(ics).toContain('CATEGORIES:work,q1')
    expect(ics).toContain('RELATED-TO:parent-1')
    expect(ics).toContain('X-APPLE-SORT-ORDER:7')
    const [t] = parseTasks(report(ics), '/l/')
    expect(t).toMatchObject({
      uid: 'child-1',
      start: at(2026, 12, 3),
      startAllDay: false,
      due: at(2026, 12, 4, 15, 30),
      dueAllDay: false,
      priority: 1,
      categories: ['work', 'q1'],
      parentUid: 'parent-1',
      sortOrder: 7,
      done: false
    })
  })

  it('changes only what changed, and keeps the rest', () => {
    const ics = newTaskIcs({ title: 'A', description: 'keep me', priority: 5 }, 'u').replace(
      'END:VTODO',
      'BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VTODO'
    )
    const next = editTaskIcs(ics, { title: 'B', percent: 40, categories: [], parentUid: null, due: null })
    const [t] = parseTasks(report(next), '/l/')
    expect(t).toMatchObject({ title: 'B', description: 'keep me', priority: 5, percent: 40 })
    expect(next).toContain('STATUS:IN-PROCESS')
    expect(next).toContain('BEGIN:VALARM')
    expect(editTaskIcs(next, { percent: 0 })).toContain('STATUS:NEEDS-ACTION')
  })

  it('reads finished tasks when asked', () => {
    const done = completeTaskIcs(newTaskIcs({ title: 'Old one' }, 'u2'), true)
    const [t] = parseTasks(report(done), '/l/', true)
    expect(t).toMatchObject({ done: true, percent: 100 })
    expect(t.completedAt).toBeGreaterThan(0)
  })

  it('reads priority as high, medium and low', () => {
    expect([1, 4, 5, 6, 9, 0].map(priorityLevel)).toEqual(['high', 'high', 'medium', 'low', 'low', null])
  })

  it('sorts by hand as Nextcloud Tasks does, the others by created time from 2001', () => {
    const t = (title: string, p: Partial<Task>): Task => ({
      href: title,
      listHref: '',
      uid: title,
      title,
      priority: 0,
      ...p
    })
    const tasks = [
      t('b', { sortOrder: 5 }),
      t('a', { sortOrder: 1 }),
      t('c', { created: Date.UTC(2001, 0, 1, 0, 0, 10) })
    ]
    expect(sortTasksBy(tasks, 'manual').map((x) => x.title)).toEqual(['a', 'b', 'c'])
    expect(manualOrder(tasks[2])).toBe(10)
    expect(
      sortTasksBy([t('x', {}), t('y', { priority: 9 }), t('z', { priority: 1 })], 'priority').map(
        (x) => x.title
      )
    ).toEqual(['z', 'y', 'x'])
  })

  it('puts tasks in their views', () => {
    const now = at(2026, 12, 3, 12)
    const t = (p: Partial<Task>): Task => ({
      href: 'h',
      listHref: '',
      uid: 'u',
      title: 't',
      priority: 0,
      ...p
    })
    const late = t({ due: at(2026, 12, 1), dueAllDay: true })
    const today = t({ due: at(2026, 12, 3, 18) })
    const starts = t({ start: at(2026, 12, 3), startAllDay: true })
    const later = t({ due: at(2026, 12, 9), dueAllDay: true })
    const high = t({ priority: 2 })
    const done = t({ done: true, due: at(2026, 12, 3) })
    expect([late, today, starts, later, high, done].map((x) => inView(x, 'today', now))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false
    ])
    expect(inView(later, 'upcoming', now)).toBe(true)
    expect(inView(high, 'important', now)).toBe(true)
    expect(inView(done, 'completed', now)).toBe(true)
    expect(overdue(late, now)).toBe(true)
    expect(overdue(t({ due: at(2026, 12, 3), dueAllDay: true }), now)).toBe(false)
    expect(overdue(t({ due: at(2026, 12, 3, 9) }), now)).toBe(true)
  })

  it('puts subtasks under their task', () => {
    const t = (uid: string, parentUid?: string): Task => ({
      href: uid,
      listHref: '/l/',
      uid,
      title: uid,
      priority: 0,
      parentUid
    })
    const all = [t('p'), t('c1', 'p'), t('c2', 'p'), t('g', 'c1'), t('orphan', 'gone')]
    const tree = taskTree(all)
    expect(tree.map((n) => n.task.uid)).toEqual(['p', 'orphan'])
    expect(tree[0].children.map((n) => n.task.uid)).toEqual(['c1', 'c2'])
    expect(tree[0].children[0].children.map((n) => n.task.uid)).toEqual(['g'])
    expect(subtasksOf(all[0], all).map((x) => x.uid)).toEqual(['c1', 'g', 'c2'])
  })

  it('shows tasks with a due date in the calendar', () => {
    const t: Task = {
      href: '/l/a.ics',
      listHref: '/l/',
      uid: 'a',
      title: 'Pay',
      priority: 0,
      due: at(2026, 12, 3),
      dueAllDay: true
    }
    const [e] = tasksAsEvents([t, { ...t, href: '/l/b.ics', due: undefined }])
    expect(e).toMatchObject({
      id: 'task:/l/a.ics',
      allDay: true,
      start: at(2026, 12, 3),
      end: at(2026, 12, 4),
      calendarHref: '/l/'
    })
  })
})

describe('adding a task in one line', () => {
  const now = new Date(2026, 11, 3, 10).getTime() // a Thursday
  const day = (d: number): number => new Date(2026, 11, d).getTime()

  it('takes the day, importance and tags out of the title', () => {
    expect(parseQuickAdd('Call Erik tomorrow !', now)).toEqual({
      title: 'Call Erik',
      dueDay: day(4),
      priority: 1
    })
    expect(parseQuickAdd('Report today #work #q1', now)).toEqual({
      title: 'Report',
      dueDay: day(3),
      categories: ['work', 'q1']
    })
    expect(parseQuickAdd('Plan on monday', now).dueDay).toBe(day(7))
    expect(parseQuickAdd('Plan thursday', now).dueDay).toBe(day(10))
    expect(parseQuickAdd('Review next week', now).dueDay).toBe(day(7))
    expect(parseQuickAdd('Renew in 10 days', now)).toEqual({ title: 'Renew', dueDay: day(13) })
  })

  it('knows the Swedish words too', () => {
    expect(parseQuickAdd('Ring Erik imorgon !', now)).toEqual({
      title: 'Ring Erik',
      dueDay: day(4),
      priority: 1
    })
    expect(parseQuickAdd('Ring Erik i morgon', now)).toEqual({ title: 'Ring Erik', dueDay: day(4) })
    expect(parseQuickAdd('Rapport idag #jobb', now)).toEqual({
      title: 'Rapport',
      dueDay: day(3),
      categories: ['jobb']
    })
    expect(parseQuickAdd('Rapport i dag', now).dueDay).toBe(day(3))
    expect(parseQuickAdd('Planera på måndag', now)).toEqual({ title: 'Planera', dueDay: day(7) })
    expect(parseQuickAdd('Planera Torsdag', now).dueDay).toBe(day(10))
    expect(parseQuickAdd('Städa lördag', now).dueDay).toBe(day(5))
    expect(parseQuickAdd('Granska nästa vecka', now).dueDay).toBe(day(7))
    expect(parseQuickAdd('Förnya om 10 dagar', now)).toEqual({ title: 'Förnya', dueDay: day(13) })
    expect(parseQuickAdd('Förnya om 1 dag', now).dueDay).toBe(day(4))
  })

  it('leaves a plain title as it is', () => {
    expect(parseQuickAdd('Buy milk', now)).toEqual({ title: 'Buy milk' })
    expect(parseQuickAdd('Today', now)).toEqual({ title: 'Today', dueDay: day(3) })
  })
})

describe('start and due', () => {
  it('stay both days or both times', () => {
    const ics = newTaskIcs(
      {
        title: 'A',
        start: new Date(2026, 11, 3).getTime(),
        startAllDay: true,
        dueDay: new Date(2026, 11, 4).getTime()
      },
      'u'
    )
    const timed = editTaskIcs(ics, { due: { at: new Date(2026, 11, 4, 16, 30).getTime(), allDay: false } })
    const [t] = parseTasks(report(timed), '/l/')
    expect(t).toMatchObject({ dueAllDay: false, startAllDay: false, start: new Date(2026, 11, 3).getTime() })
    const days = editTaskIcs(timed, { start: { at: new Date(2026, 11, 2).getTime(), allDay: true } })
    const [d] = parseTasks(report(days), '/l/')
    expect(d).toMatchObject({ startAllDay: true, dueAllDay: true, due: new Date(2026, 11, 4).getTime() })
  })
})
