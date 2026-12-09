import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ session: { fromPartition: () => ({}) } }))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

const { safeHtml } = await import('./mail-parse')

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
