import { describe, expect, it } from 'vitest'
import { decodePreview, hasAttachments, labelsOf, previewPart, previewText } from './mail-preview'

const text = { part: '1', type: 'text/plain', parameters: { charset: 'utf-8' }, encoding: '7bit' }
const html = { part: '2', type: 'text/html', parameters: { charset: 'utf-8' }, encoding: 'quoted-printable' }

describe('hasAttachments', () => {
  it('sees attachments, not the text or its pictures', () => {
    expect(hasAttachments(text)).toBe(false)
    expect(hasAttachments({ type: 'multipart/alternative', childNodes: [text, html] })).toBe(false)
    expect(
      hasAttachments({
        type: 'multipart/related',
        childNodes: [html, { type: 'image/png', id: '<logo>', disposition: 'inline' }]
      })
    ).toBe(false)
    expect(
      hasAttachments({
        type: 'multipart/mixed',
        childNodes: [text, { type: 'application/pdf', disposition: 'attachment' }]
      })
    ).toBe(true)
    expect(hasAttachments({ type: 'multipart/mixed', childNodes: [text, { type: 'image/jpeg' }] })).toBe(true)
  })
})

describe('previewPart', () => {
  it('prefers plain text, then HTML, and skips attachments', () => {
    expect(previewPart({ type: 'multipart/alternative', childNodes: [text, html] })?.part).toBe('1')
    expect(previewPart({ type: 'multipart/alternative', childNodes: [html] })?.part).toBe('2')
    expect(
      previewPart({
        type: 'multipart/mixed',
        childNodes: [{ ...text, disposition: 'attachment' }, html]
      })?.part
    ).toBe('2')
  })
})

describe('decodePreview', () => {
  it('decodes quoted-printable cut off in the middle, and HTML', () => {
    expect(
      decodePreview(Buffer.from('<p>Hej d=C3=A5 &amp; v=\r\n=C3=A4lkommen</p><style>x{}</style>=C3'), html)
    ).toBe('Hej då & välkommen')
  })
  it('decodes base64 cut off in the middle', () => {
    const b64 = Buffer.from('Hello there, how are you?').toString('base64')
    expect(decodePreview(Buffer.from(b64.slice(0, 18)), { ...text, encoding: 'base64' })).toBe('Hello there,')
  })
  it('reads other character sets', () => {
    expect(
      decodePreview(Buffer.from([0x47, 0xf6, 0x74, 0x65, 0x62, 0x6f, 0x72, 0x67]), {
        ...text,
        parameters: { charset: 'iso-8859-1' }
      })
    ).toBe('Göteborg')
  })
})

describe('previewText', () => {
  it('leaves out quotes and the signature', () => {
    expect(previewText('Thanks!\n\n> earlier\n> text\nSee you\n-- \nAlice')).toBe('Thanks! See you')
  })
})

describe('labelsOf', () => {
  it('keeps the user’s keywords', () => {
    expect(labelsOf(['\\Seen', '$MDNSent', 'Work', '$label1', 'NonJunk'])).toEqual(['Work', '$label1'])
  })
})
