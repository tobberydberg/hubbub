import ICAL from 'ical.js'
import { describe, expect, it } from 'vitest'
import {
  actionItems,
  isMine,
  meetingNoteTemplate,
  meetingNoteTitle,
  noteFor,
  noteLinksIn,
  notesToHtml,
  setNoteLinkIcs,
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
