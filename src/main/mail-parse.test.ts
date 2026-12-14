import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ session: { fromPartition: () => ({}) } }))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

const { parseMessage, safeHtml } = await import('./mail-parse')

describe('safeHtml', () => {
  it('keeps what marks a quote, for Mail to fold it away', async () => {
    const { html } = await safeHtml(
      '<blockquote type="cite" cite="mid:x@example.test">old</blockquote><div id="divRplyFwdMsg">From:</div><div id="appendonsend"></div>',
      false
    )
    expect(html).toBe(
      '<blockquote type="cite">old</blockquote><div id="divRplyFwdMsg">From:</div><div id="appendonsend"></div>'
    )
  })
  it('but no other ids or types', async () => {
    const { html } = await safeHtml(
      '<div id="app">x</div><blockquote type="other">y</blockquote><p id="divRplyFwdMsg">z</p>',
      false
    )
    expect(html).toBe('<div>x</div><blockquote>y</blockquote><p>z</p>')
  })
  it("keeps the head's styles, cleaned like the body's", async () => {
    const { html, remote } = await safeHtml(
      '<html><head><title>News</title><style>td{color:#333}</style><style>p{background:url(https://example.com/x.png)}</style></head><body class="b"><p>Hi</p></body></html>',
      false
    )
    expect(html).toBe(
      '<style>td{color:#333}</style><style>p{background:url(about:blank#example.com/x.png)}</style><p>Hi</p>'
    )
    expect(remote).toBe(1)
  })
  it('leaves a head without styles, and mail without a head, as they were', async () => {
    const { headStylesInBody } = await import('./mail-parse')
    const plain = '<p>Hi</p>'
    expect(headStylesInBody(plain)).toBe(plain)
    const noStyle = '<html><head><title>x</title></head><body><p>Hi</p></body></html>'
    expect(headStylesInBody(noStyle)).toBe(noStyle)
  })
  it('still cleans the styles of the elements that keep a quote mark', async () => {
    const r = await safeHtml(
      '<div id="divRplyFwdMsg" style="background:url(https://example.com/x.png)">a</div><blockquote type="cite" style="color:red">b</blockquote>',
      false
    )
    expect(r.remote).toBe(1)
    expect(r.html).toBe(
      '<div style="background:url(about:blank#example.com/x.png)" id="divRplyFwdMsg">a</div><blockquote style="color:red" type="cite">b</blockquote>'
    )
  })
})

const ics = (uid: string, method = 'REQUEST'): string =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:${method}\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:20261215T100000Z\r\nSUMMARY:${uid}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`

/** A message: its headers, then multipart/mixed parts (each with its own headers) */
const mime = (subject: string, parts: string[]): string =>
  `From: a@example.test\r\nTo: b@example.test\r\nSubject: ${subject}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B${subject.length}\r\n\r\n` +
  parts.map((p) => `--B${subject.length}\r\n${p}\r\n`).join('') +
  `--B${subject.length}--\r\n`

describe('parseMessage, calendar parts', () => {
  it('finds every one: attached, in the text, and in forwarded messages, a few deep', async () => {
    const deepest = mime('deepest one', [`Content-Type: text/calendar; name=d.ics\r\n\r\n${ics('d')}`])
    const inner = mime('inner', [
      `Content-Type: multipart/alternative; boundary=ALT\r\n\r\n--ALT\r\nContent-Type: text/plain\r\n\r\nhi\r\n--ALT\r\nContent-Type: text/calendar; method=PUBLISH\r\n\r\n${ics('b', 'PUBLISH')}\r\n--ALT--`,
      `Content-Type: application/ics; name=c.ics\r\nContent-Disposition: attachment; filename=c.ics\r\n\r\n${ics('c')}`,
      `Content-Type: message/rfc822\r\n\r\n${deepest}`
    ])
    const outer = mime('Fwd: invitations', [
      'Content-Type: text/plain\r\n\r\nSee these.',
      `Content-Type: text/calendar; name=a.ics\r\nContent-Disposition: attachment; filename=a.ics\r\n\r\n${ics('a')}`,
      `Content-Type: message/rfc822\r\nContent-Disposition: attachment; filename=fw.eml\r\n\r\n${inner}`
    ])
    const body = await parseMessage(outer, { remote: false })
    expect(body.calendar.map((c) => [c.method, /UID:(\w+)/.exec(c.ics)?.[1]])).toEqual([
      ['REQUEST', 'a'],
      ['PUBLISH', 'b'],
      ['REQUEST', 'c'],
      ['REQUEST', 'd']
    ])
    // The forwarded message itself stays an attachment
    expect(body.attachments.map((a) => a.type)).toEqual(['text/calendar', 'message/rfc822'])
  })
})
