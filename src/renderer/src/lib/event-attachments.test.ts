import { describe, expect, it } from 'vitest'
import ICAL from 'ical.js'
import { attachmentsOf } from './caldav'
import { newEventIcs, updateEventIcs, type EventDraft } from './ical-edit'

const draft: EventDraft = {
  title: 'Review',
  start: Date.UTC(2026, 11, 3, 9),
  end: Date.UTC(2026, 11, 3, 10),
  allDay: false,
  location: '',
  description: '',
  reminder: null,
  repeat: null,
  attendees: [],
  attachments: [
    {
      url: 'https://cloud.example/s/AbC123',
      name: '/Calendar/Plan; draft: v2.pdf',
      mime: 'application/pdf',
      fileId: '42',
      hasPreview: true,
      sharedTypes: '3'
    },
    { url: 'https://cloud.example/f/43', name: '/Docs/Notes.md', mime: 'text/markdown', fileId: '43' }
  ]
}

const vevent = (ics: string): ICAL.Component =>
  new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent')!

describe('event attachments', () => {
  it('are written as Nextcloud Calendar writes them, and read back', () => {
    const ics = newEventIcs(draft, 'uid-1', null)
    // Long lines are folded
    const flat = ics.replace(/\r\n /g, '')
    expect(flat).toContain('FILENAME="/Calendar/Plan; draft: v2.pdf";X-NC-FILE-ID=42')
    expect(flat).toContain('X-NC-SHARED-TYPES=3:https://cloud.example/s/AbC123')
    expect(attachmentsOf(vevent(ics))).toEqual([
      draft.attachments![0],
      { ...draft.attachments![1], hasPreview: false, sharedTypes: undefined }
    ])
  })

  it('are kept as they are when the draft leaves them out, and files sent inside an invitation stay', () => {
    const base = newEventIcs(draft, 'uid-1', null).replace(
      'END:VEVENT',
      'ATTACH;ENCODING=BASE64;VALUE=BINARY;FMTTYPE=text/plain;X-FILENAME=a.txt:aGVsbG8=\r\nEND:VEVENT'
    )
    const kept = updateEventIcs(base, { ...draft, attachments: undefined }, null)
    expect(attachmentsOf(vevent(kept))).toHaveLength(2)
    const changed = updateEventIcs(base, { ...draft, attachments: [draft.attachments![1]] }, null)
    expect(attachmentsOf(vevent(changed)).map((a) => a.fileId)).toEqual(['43'])
    expect(changed.replace(/\r\n /g, '')).toContain('aGVsbG8=')
  })
})
