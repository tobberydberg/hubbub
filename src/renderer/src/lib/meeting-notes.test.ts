import ICAL from 'ical.js'
import { describe, expect, it } from 'vitest'
import {
  actionItems,
  inviteeUsers,
  isMine,
  meetingNoteTemplate,
  meetingNoteTitle,
  noteFor,
  noteLinksIn,
  noteSharePlan,
  notesToHtml,
  setNoteLinkIcs,
  sharedMeetingNote,
  withoutEmptyItems
} from './meeting-notes'

const ics = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:sync-1',
  'DTSTART:20261202T090000Z',
  'DTEND:20261202T100000Z',
  'RRULE:FREQ=WEEKLY',
  'SEQUENCE:3',
  'SUMMARY:Weekly product sync',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:sync-1',
  'RECURRENCE-ID:20261209T090000Z',
  'DTSTART:20261209T100000Z',
  'DTEND:20261209T110000Z',
  'SUMMARY:Weekly product sync (moved)',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n')

const master = (text: string): ICAL.Component =>
  new ICAL.Component(ICAL.parse(text))
    .getAllSubcomponents('vevent')
    .find((v) => !v.hasProperty('recurrence-id'))!

describe('meeting notes on the event', () => {
  it('names notes per user and occurrence on the series, and changes nothing else', () => {
    let out = setNoteLinkIcs(ics, { user: 'alice', occurrence: '20261202T090000Z', noteId: 12 })
    out = setNoteLinkIcs(out, { user: 'alice', occurrence: '20261209T090000Z', noteId: 13 })
    out = setNoteLinkIcs(out, { user: 'bob', occurrence: '20261202T090000Z', noteId: 40 })
    // The same one again replaces it
    out = setNoteLinkIcs(out, { user: 'alice', occurrence: '20261202T090000Z', noteId: 14 })
    const links = noteLinksIn(master(out))
    expect(links).toHaveLength(3)
    expect(noteFor(links, 'alice', '20261202T090000Z')).toBe(14)
    expect(noteFor(links, 'alice', '20261209T090000Z')).toBe(13)
    expect(noteFor(links, 'bob', '20261202T090000Z')).toBe(40)
    expect(noteFor(links, 'carol', '20261202T090000Z')).toBeUndefined()
    expect(master(out).getFirstPropertyValue('sequence')).toBe(3)
    expect(out).toContain('RECURRENCE-ID:20261209T090000Z')
    // The changed occurrence carries them too
    const moved = new ICAL.Component(ICAL.parse(out))
      .getAllSubcomponents('vevent')
      .find((v) => v.hasProperty('recurrence-id'))!
    expect(noteFor(noteLinksIn(moved), 'alice', '20261209T090000Z')).toBe(13)
  })
})

describe('the note', () => {
  const e = {
    title: 'Weekly: product/sync',
    start: new Date(2026, 11, 2, 10).getTime(),
    end: new Date(2026, 11, 2, 11).getTime()
  }
  it('is titled by day and meeting', () => {
    expect(meetingNoteTitle(e)).toBe('2026-12-02 Weekly  product sync'.replace('  ', ' '))
  })
  it('starts from the template', () => {
    const t = meetingNoteTemplate(e)
    expect(t.startsWith('# 2026-12-02 Weekly product sync\n')).toBe(true)
    expect(t).toContain('## Agenda')
    expect(t).toContain('## Notes')
    expect(t).toContain('## Action items')
  })
})

describe('action items', () => {
  const note = [
    '# Sync',
    '## Notes',
    '- [ ] not an action item, but a checkbox in the notes',
    '## Action items',
    '- [ ] Decide on the Apple developer account · you · Fri',
    '- [x] Draft release notes for 0.11 · Anna · Thu',
    '- Send the demo video (Ben)',
    '- [ ] Ask @carol about the budget',
    '- [ ] ',
    '## Next time',
    '- [ ] not this one'
  ].join('\n')

  it('are read from their section, with who and when', () => {
    expect(actionItems(note)).toEqual([
      { text: 'Decide on the Apple developer account', done: false, who: 'you', due: 'Fri' },
      { text: 'Draft release notes for 0.11', done: true, who: 'Anna', due: 'Thu' },
      { text: 'Send the demo video', done: false, who: 'Ben' },
      { text: 'Ask @carol about the budget', done: false, who: 'carol' }
    ])
  })

  it('are yours by "you", your name, first name or user id', () => {
    const me = { id: 'anna.berg', name: 'Anna Berg' }
    const [a, b, c, d] = actionItems(note)
    expect([a, b, c, d].map((i) => isMine(i, me))).toEqual([true, true, false, false])
    expect(isMine({ text: 'x', done: false, who: '@anna.berg' }, me)).toBe(true)
  })

  it('without a section, every checkbox counts', () => {
    expect(actionItems('- [ ] one\n- two\n- [x] three').map((i) => i.text)).toEqual(['one', 'three'])
  })
})

describe('notes as mail', () => {
  it('becomes simple, escaped HTML', () => {
    const html = notesToHtml(
      '# Title\n\nSome **bold** <b>text</b>\n\n- [ ] open\n- [x] done\n1. first\n2. second'
    )
    expect(html).toBe(
      '<h2>Title</h2><p>Some <b>bold</b> &lt;b&gt;text&lt;/b&gt;</p><ul><li>☐ open</li><li>☑ done</li></ul><ol><li>first</li><li>second</li></ol>'
    )
  })
  it('leaves out the template’s empty items', () => {
    expect(withoutEmptyItems('## Agenda\n\n1. \n\n## Action items\n\n- [ ] \n- [ ] real\n')).toBe(
      '## Agenda\n\n## Action items\n\n- [ ] real'
    )
  })
})

describe('inviteeUsers', () => {
  const people = [
    { id: 'bob', name: 'Bob Test', subline: 'bob@example.test' },
    { id: 'carol', name: 'Carol Test', subline: 'carol@example.test' },
    { id: 'ake', name: 'Åke Lund' }
  ]
  it('finds server users by their address, and leaves you, rooms and mail-only people without one', () => {
    const found = inviteeUsers(
      [
        { name: 'Alice', email: 'alice@example.test', isMe: true },
        { name: 'Bob', email: 'BOB@example.test', isMe: false },
        { name: 'Carol Test', email: 'carol@elsewhere.example', isMe: false },
        { name: 'Room 1', email: 'room1@example.test', isMe: false, resource: true },
        { name: 'Ake Lund', isMe: false }
      ],
      people
    )
    expect(found.map((i) => [i.person.name, i.userId])).toEqual([
      ['Bob', 'bob'],
      // Same name, another address: not taken for the user
      ['Carol Test', undefined],
      ['Ake Lund', 'ake']
    ])
  })
})

describe('noteSharePlan', () => {
  const shares = [
    { id: '1', user: 'bob', permissions: 3 },
    { id: '2', user: 'carol', permissions: 1 },
    { id: '3', user: 'dave', permissions: 3 }
  ]
  it('shares with those invited who have no share yet, and ends its own shares of those no longer invited', () => {
    expect(
      noteSharePlan({
        on: true,
        users: ['bob', 'carol', 'erin', 'alice'],
        owner: 'alice',
        shares,
        made: { bob: '1', dave: '3', gone: '9' }
      })
    ).toEqual({ add: ['erin'], remove: ['3'], made: { bob: '1' } })
  })
  it('off: ends only the shares it made', () => {
    expect(
      noteSharePlan({ on: false, users: ['bob', 'carol'], owner: 'alice', shares, made: { bob: '1' } })
    ).toEqual({ add: [], remove: ['1'], made: {} })
  })
})

describe('sharedMeetingNote', () => {
  const shares = [
    { owner: 'bob', fileId: 7, path: '/2026-12-02 Weekly product sync.md', permissions: 3 },
    { owner: 'alice', fileId: 42, path: '/2026-12-02 Weekly product sync (2).md', permissions: 3 },
    { owner: 'alice', fileId: 43, path: '/2026-12-09 Weekly product sync.md', permissions: 1 }
  ]
  it('takes the note the event names, the organizer’s first', () => {
    expect(
      sharedMeetingNote(shares, {
        links: [
          { user: 'bob', occurrence: '', noteId: 7 },
          { user: 'alice', occurrence: '', noteId: 42 }
        ],
        organizer: 'alice',
        fileName: 'x.md'
      })?.fileId
    ).toBe(42)
  })
  it('else the organizer’s file with the notes’ name', () => {
    expect(
      sharedMeetingNote(shares, {
        links: [],
        organizer: 'alice',
        fileName: '2026-12-09 Weekly product sync.md'
      })?.fileId
    ).toBe(43)
    expect(sharedMeetingNote(shares, { links: [], fileName: '2026-12-09 Weekly product sync.md' })).toBe(
      undefined
    )
  })
})

describe('action items under a Swedish heading', () => {
  it('are found whatever language the template was made in', () => {
    const note =
      '# Möte\n## Anteckningar\n- [ ] inte den här\n## Åtgärdspunkter\n- [ ] Skicka bilderna · du\n'
    expect(actionItems(note).map((i) => i.text)).toEqual(['Skicka bilderna'])
  })
})
