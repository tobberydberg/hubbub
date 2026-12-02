import { describe, expect, it } from 'vitest'
import { serverCopy, type ServerCertificate } from './smime-server'

const end = Date.UTC(2027, 0, 1)
const local = { emails: ['alice@example.test'], name: 'alice Test', notAfter: end }
const cert = (id: number, notAfter: number, over: Partial<ServerCertificate> = {}): ServerCertificate => ({
  id,
  emailAddress: 'alice@example.test',
  hasKey: true,
  info: { commonName: 'alice Test', notAfter: notAfter / 1000 },
  ...over
})

describe('server copy of a certificate', () => {
  it('finds the same certificate on the server', () => {
    expect(serverCopy(local, [cert(2, end)])).toEqual({ state: 'there', id: 2 })
  })
  it('offers to replace older ones for the same address', () => {
    const older = Date.UTC(2026, 0, 1)
    expect(serverCopy(local, [cert(2, older), cert(3, older - 1000)])).toEqual({
      state: 'older',
      ids: [2, 3]
    })
  })
  it('a newer one on the server, another address, or one without its key: copy', () => {
    expect(serverCopy(local, [cert(2, Date.UTC(2028, 0, 1))])).toEqual({ state: 'none' })
    expect(serverCopy(local, [cert(2, end, { emailAddress: 'bob@example.test' })])).toEqual({ state: 'none' })
    expect(serverCopy(local, [cert(2, end, { hasKey: false })])).toEqual({ state: 'none' })
    expect(serverCopy(local, [])).toEqual({ state: 'none' })
  })
  it('the same end but another name is another certificate', () => {
    expect(
      serverCopy(local, [cert(2, end, { info: { commonName: 'Someone', notAfter: end / 1000 } })])
    ).toEqual({
      state: 'none'
    })
  })
})
