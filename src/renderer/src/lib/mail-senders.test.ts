import { describe, expect, it } from 'vitest'
import { colleagueOf, domainOf, limiter, pictureKey } from './mail-senders'

describe('pictureKey', () => {
  it('keeps a picture per server, sources and address', () => {
    expect(pictureKey('s1', { nextcloud: true, microsoft: true }, ' Anna@Example.com ')).toBe(
      's1|nm|anna@example.com'
    )
    expect(pictureKey('s1', { nextcloud: false, microsoft: true }, 'a@b')).toBe('s1|m|a@b')
  })
})

describe('colleagueOf', () => {
  it('is someone at the account’s own domain', () => {
    expect(domainOf('Anna@Contoso.TEST')).toBe('contoso.test')
    expect(domainOf('nobody')).toBe('')
    expect(colleagueOf('alice@contoso.test', 'bob@CONTOSO.test')).toBe(true)
    expect(colleagueOf('alice@contoso.test', 'news@shop.example')).toBe(false)
    expect(colleagueOf('alice@contoso.test', 'contoso.test')).toBe(false)
  })
})

describe('limiter', () => {
  it('runs at most so many at a time, in order', async () => {
    const run = limiter(2)
    let now = 0
    let most = 0
    const started: number[] = []
    const job = (n: number) => () =>
      new Promise<number>((resolve) => {
        started.push(n)
        now++
        most = Math.max(most, now)
        setTimeout(() => {
          now--
          resolve(n * 10)
        }, 5)
      })
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => run(job(n))))
    expect(results).toEqual([10, 20, 30, 40, 50])
    expect(most).toBe(2)
    expect(started).toEqual([1, 2, 3, 4, 5])
  })

  it('goes on after a job fails', async () => {
    const run = limiter(1)
    const failed = run(() => Promise.reject(new Error('no')))
    const after = run(() => Promise.resolve('yes'))
    await expect(failed).rejects.toThrow('no')
    await expect(after).resolves.toBe('yes')
  })
})
