import { describe, expect, it } from 'vitest'
import { askBeforeClose, closeKind, draftPrint } from './mail-close'

const parts = {
  to: [{ email: 'bob@example.com', name: 'Bob Test' }],
  cc: [],
  bcc: [],
  subject: 'Design review',
  text: 'Hi Bob',
  attachments: [],
  startHtml: '<div>Hi Bob</div>',
  plain: false
}

describe('draftPrint', () => {
  it('changes with the formatting, not only the words', () => {
    expect(draftPrint({ ...parts, startHtml: '<div><b>Hi</b> Bob</div>' })).not.toBe(draftPrint(parts))
  })
  it('ignores the HTML of a plain text message', () => {
    expect(draftPrint({ ...parts, plain: true, startHtml: '<p>x</p>' })).toBe(
      draftPrint({ ...parts, plain: true, startHtml: '' })
    )
  })
})

describe('askBeforeClose', () => {
  const print = draftPrint(parts)
  it('never asks about an empty message or one nothing was written in', () => {
    expect(askBeforeClose({ saved: 'changed' }, print, false)).toBe(false)
    expect(askBeforeClose({ saved: 'new' }, print, true)).toBe(false)
  })
  it('doesn’t ask when it’s saved and unchanged since', () => {
    expect(askBeforeClose({ saved: 'saved', savedPrint: print }, print, true)).toBe(false)
    // A draft opened again, not changed
    expect(askBeforeClose({ saved: 'saved' }, print, true)).toBe(false)
  })
  it('asks when something written isn’t saved yet', () => {
    expect(askBeforeClose({ saved: 'changed' }, print, true)).toBe(true)
    expect(askBeforeClose({ saved: 'changed', savedPrint: 'older' }, print, true)).toBe(true)
    expect(askBeforeClose({ saved: 'failed', savedPrint: 'older' }, print, true)).toBe(true)
    expect(askBeforeClose({ saved: 'saving', savedPrint: 'older' }, print, true)).toBe(true)
  })
  it('doesn’t ask when it was changed back to what the draft says', () => {
    expect(askBeforeClose({ saved: 'changed', savedPrint: print }, print, true)).toBe(false)
  })
})

describe('closeKind', () => {
  it('names whom a reply or forward is to', () => {
    expect(closeKind({ answers: {}, to: parts.to })).toEqual({ kind: 'reply', name: 'Bob Test' })
    expect(closeKind({ forwards: [{}], to: [{ email: 'c@example.com' }] })).toEqual({
      kind: 'forward',
      name: 'c@example.com'
    })
    expect(closeKind({ forwards: [], to: [] })).toEqual({ kind: 'new', name: '' })
  })
})
