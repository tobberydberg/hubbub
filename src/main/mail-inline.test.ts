import MailComposer from 'nodemailer/lib/mail-composer'
import { simpleParser } from 'mailparser'
import { describe, expect, it } from 'vitest'
import { inlinePictures } from './mail-inline'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

describe('inlinePictures', () => {
  it('turns pasted pictures into parts the text points at', () => {
    const r = inlinePictures(
      `<p>Hi</p><img alt="a" src="data:image/png;base64,${PNG}" width="10"><IMG src='data:image/gif;base64,${GIF}'>`,
      'example.com'
    )
    expect(r.html).not.toContain('data:')
    expect(r.pictures.map((p) => [p.contentType, p.filename])).toEqual([
      ['image/png', 'picture-1.png'],
      ['image/gif', 'picture-2.gif']
    ])
    expect(r.pictures[0].content.subarray(1, 4).toString()).toBe('PNG')
    expect(r.pictures[0].cid).toMatch(/^[0-9a-f]{32}@example\.com$/)
    expect(r.html).toContain(`<img alt="a" src="cid:${r.pictures[0].cid}" width="10">`)
    expect(r.html).toContain(`src="cid:${r.pictures[1].cid}"`)
  })
  it('keeps one part for a picture used twice', () => {
    const img = `<img src="data:image/png;base64,${PNG}">`
    const r = inlinePictures(img + img)
    expect(r.pictures).toHaveLength(1)
    expect(r.html.match(/cid:/g)).toHaveLength(2)
  })
  it('leaves everything else as it is', () => {
    const html =
      '<p>data:image/png;base64,AAAA in the text</p><img src="https://example.com/a.png"><img src="cid:x@y"><img src="data:text/html;base64,PGI+"><a href="data:image/png;base64,AAAA">x</a><img src="data:image/png,notbase64">'
    expect(inlinePictures(html)).toEqual({ html, pictures: [] })
    expect(inlinePictures('')).toEqual({ html: '', pictures: [] })
  })
  it('makes a message every mail app shows: a related part with a Content-ID, and no data: URL', async () => {
    const { html, pictures } = inlinePictures(`<p>Look</p><img src="data:image/png;base64,${PNG}">`)
    const raw = await new MailComposer({
      text: 'Look',
      html,
      attachments: [
        ...pictures.map((p) => ({ ...p, contentDisposition: 'inline' as const })),
        { filename: 'notes.txt', contentType: 'text/plain', content: Buffer.from('hi') }
      ],
      disableFileAccess: true,
      disableUrlAccess: true
    })
      .compile()
      .build()
    const text = raw.toString('utf8')
    expect(text).toMatch(/Content-Type: multipart\/related/)
    expect(text).toContain(`Content-ID: <${pictures[0].cid}>`)
    expect(text).toMatch(/Content-Disposition: inline/)
    expect(text).not.toContain('data:image')
    // Read again (a draft opened, the Outbox): the picture is in the text, not among the attachments
    const parsed = await simpleParser(raw)
    expect(parsed.html).toContain('data:image/png;base64,')
    expect(parsed.attachments.filter((a) => !a.related).map((a) => a.filename)).toEqual(['notes.txt'])
  })
})
