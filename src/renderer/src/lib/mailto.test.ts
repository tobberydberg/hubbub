import { describe, expect, it } from 'vitest'
import { parseMailto } from './mailto'

describe('parseMailto', () => {
  it('reads the addresses, subject and body', () => {
    expect(
      parseMailto(
        'mailto:anna@example.com,bo@example.com?cc=cy@example.com&subject=Hello%20there&body=Line%201%0D%0ALine%202'
      )
    ).toEqual({
      to: [{ email: 'anna@example.com' }, { email: 'bo@example.com' }],
      cc: [{ email: 'cy@example.com' }],
      bcc: [],
      subject: 'Hello there',
      body: 'Line 1\nLine 2'
    })
  })

  it('takes to= and bcc= too, and encoded addresses', () => {
    const m = parseMailto('mailto:?to=%22Lee%2C%20Ann%22%20%3Cann%40x.se%3E&bcc=hidden@x.se')
    expect(m?.to).toEqual([{ name: 'Lee, Ann', email: 'ann@x.se' }])
    expect(m?.bcc).toEqual([{ email: 'hidden@x.se' }])
  })

  it('leaves out other fields, line breaks in the subject, and empty links', () => {
    const m = parseMailto('MAILTO:a@x.se?in-reply-to=%3Cid%3E&subject=One%0ATwo&x=%E0%A4%A')
    expect(m).toEqual({ to: [{ email: 'a@x.se' }], cc: [], bcc: [], subject: 'One Two', body: '' })
    expect(parseMailto('mailto:')).toBeNull()
    expect(parseMailto('https://x.se')).toBeNull()
  })
})
