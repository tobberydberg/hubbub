// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { matchNcAddress, signatureHtml, type NcSenderAddress } from './mail-signature'

const LIST: NcSenderAddress[] = [
  { email: 'alice@example.test', name: 'Alice', account: 1, signature: '' },
  { email: 'alice.mailonly@example.test', name: 'Alice', account: 1, aliasId: 1, signature: '' },
  { email: 'Alice@Example.test', name: 'Alice', account: 2, aliasId: 5, signature: '' }
]

describe('matchNcAddress', () => {
  it('finds the same address, in any case, an account before an alias', () => {
    expect(matchNcAddress(LIST, ' ALICE@example.test ')?.account).toBe(1)
    expect(matchNcAddress(LIST, 'alice@example.test')?.aliasId).toBeUndefined()
    expect(matchNcAddress(LIST, 'alice.mailonly@example.test')?.aliasId).toBe(1)
  })
  it('none for another address, or none given', () => {
    expect(matchNcAddress(LIST, 'bob@example.test')).toBeUndefined()
    expect(matchNcAddress(LIST, '')).toBeUndefined()
    expect(matchNcAddress([], 'alice@example.test')).toBeUndefined()
  })
})

describe('signatureHtml', () => {
  it('keeps the lines of a text signature, made safe', () => {
    expect(signatureHtml('Alice Test\nSales & support, 1 < 2\n')).toBe(
      'Alice Test<br>Sales &amp; support, 1 &lt; 2'
    )
  })
  it('keeps HTML as it is, and nothing as nothing', () => {
    expect(signatureHtml('<b>Alice</b>')).toBe('<b>Alice</b>')
    expect(signatureHtml('  \n')).toBe('')
  })
})
