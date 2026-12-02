import { describe, expect, it } from 'vitest'
import { linkBlock, linkPassword } from './mail-links'

describe('large files as links', () => {
  const link = {
    uid: '1',
    name: 'Q4 <report>.pdf',
    size: 32 * 1024 * 1024,
    url: 'https://cloud.example.test/s/AbC123',
    path: '/Mail attachments/Q4 <report>.pdf',
    expires: new Date(2027, 0, 2).getTime()
  }

  it('goes into the text with its name, size and end, escaped', () => {
    const b = linkBlock(link)
    expect(b.html).toContain('href="https://cloud.example.test/s/AbC123"')
    expect(b.html).toContain('Q4 &lt;report&gt;.pdf')
    expect(b.html).not.toContain('<report>')
    expect(b.text).toContain('Q4 <report>.pdf (32 MB): https://cloud.example.test/s/AbC123')
    expect(b.text).toMatch(/until .*2027/)
    expect(b.text).not.toContain('password')
  })

  it('says it has a password, and never what it is', () => {
    const b = linkBlock({ ...link, password: 'secretPW123' })
    expect(b.text).toContain('password protected')
    expect(b.html + b.text).not.toContain('secretPW123')
  })

  it('makes passwords without look-alike characters', () => {
    const p = linkPassword()
    expect(p).toHaveLength(16)
    expect(p).not.toMatch(/[0O1lI]/)
    expect(linkPassword()).not.toBe(p)
  })
})
