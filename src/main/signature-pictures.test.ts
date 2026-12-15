import { describe, expect, it } from 'vitest'
import { fetchSignaturePicture, sniffPicture } from './signature-pictures'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s)

type Answer = { status?: number; type?: string; body?: Uint8Array; location?: string; length?: number }

/** A web that answers each address as given, noting what was asked and how */
function web(answers: Record<string, Answer | (() => Promise<Response>)>) {
  const asked: { url: string; init?: RequestInit }[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    asked.push({ url, init })
    const a = answers[url]
    if (!a) throw new TypeError('fetch failed')
    if (typeof a === 'function') return a()
    const headers = new Headers()
    if (a.type) headers.set('content-type', a.type)
    if (a.location) headers.set('location', a.location)
    if (a.length !== undefined) headers.set('content-length', String(a.length))
    return new Response(a.body ?? null, { status: a.status ?? 200, headers })
  }) as typeof fetch
  return { fetcher, asked }
}

describe('sniffPicture', () => {
  it('knows PNG, JPEG, GIF and WebP by their first bytes, and nothing else', () => {
    expect(sniffPicture(PNG)).toBe('image/png')
    expect(sniffPicture(JPEG)).toBe('image/jpeg')
    expect(sniffPicture(bytes('GIF89a...'))).toBe('image/gif')
    expect(sniffPicture(bytes('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(sniffPicture(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull()
    expect(sniffPicture(bytes('<html>'))).toBeNull()
    expect(sniffPicture(new Uint8Array())).toBeNull()
  })
})

describe('fetchSignaturePicture', () => {
  it('keeps a picture as a data: URL, asking without cookies and not following redirects blindly', async () => {
    const { fetcher, asked } = web({ 'https://example.com/logo.png': { type: 'image/png', body: PNG } })
    const r = await fetchSignaturePicture('https://example.com/logo.png', fetcher)
    expect(r).toEqual({ src: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}` })
    expect(asked[0].init).toMatchObject({ redirect: 'manual', credentials: 'omit' })
    expect(asked[0].init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('names the picture by what it is, when the server calls it another picture type', async () => {
    const { fetcher } = web({ 'http://example.com/a': { type: 'image/jpg; charset=x', body: JPEG } })
    expect((await fetchSignaturePicture('http://example.com/a', fetcher)).src).toMatch(
      /^data:image\/jpeg;base64,/
    )
    const png = web({ 'http://example.com/b': { type: 'image/gif', body: PNG } })
    expect((await fetchSignaturePicture('http://example.com/b', png.fetcher)).src).toMatch(
      /^data:image\/png;base64,/
    )
  })

  it('asks only http(s) addresses without a password in them', async () => {
    const { fetcher, asked } = web({})
    for (const url of [
      'file:///etc/passwd',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      'ftp://example.com/a.png',
      'https://user:pw@example.com/a.png',
      'not a url',
      ''
    ])
      expect(await fetchSignaturePicture(url, fetcher)).toEqual({ error: 'address' })
    expect(asked).toEqual([])
  })

  it('follows redirects to http(s) only, and not for ever', async () => {
    const ok = web({
      'https://a.example/x': { status: 302, location: '/y' },
      'https://a.example/y': { status: 301, location: 'http://b.example/z' },
      'http://b.example/z': { type: 'image/png', body: PNG }
    })
    expect((await fetchSignaturePicture('https://a.example/x', ok.fetcher)).src).toBeTruthy()
    expect(ok.asked.map((a) => a.url)).toEqual([
      'https://a.example/x',
      'https://a.example/y',
      'http://b.example/z'
    ])
    const file = web({ 'https://a.example/x': { status: 302, location: 'file:///etc/passwd' } })
    expect(await fetchSignaturePicture('https://a.example/x', file.fetcher)).toEqual({ error: 'address' })
    expect(file.asked).toHaveLength(1)
    const loop = web({ 'https://a.example/x': { status: 307, location: 'https://a.example/x' } })
    expect(await fetchSignaturePicture('https://a.example/x', loop.fetcher)).toEqual({ error: 'address' })
    expect(loop.asked).toHaveLength(6)
    const nowhere = web({ 'https://a.example/x': { status: 302 } })
    expect(await fetchSignaturePicture('https://a.example/x', nowhere.fetcher)).toEqual({ error: 'address' })
  })

  it('takes PNG, JPEG, GIF and WebP only: not SVG, not a page dressed up as a picture', async () => {
    const svg = bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    const { fetcher } = web({
      'https://x.example/a.svg': { type: 'image/svg+xml', body: svg },
      'https://x.example/b.png': { type: 'image/png', body: svg },
      'https://x.example/c': { type: 'text/html', body: PNG },
      'https://x.example/d': { body: PNG }
    })
    for (const u of ['a.svg', 'b.png', 'c', 'd'])
      expect(await fetchSignaturePicture(`https://x.example/${u}`, fetcher)).toEqual({ error: 'type' })
  })

  it('gives up on a picture over the limit, whether or not the server says its size', async () => {
    const big = new Uint8Array(2048)
    big.set(PNG)
    const { fetcher } = web({
      'https://x.example/told': { type: 'image/png', body: PNG, length: 5000 },
      'https://x.example/untold': { type: 'image/png', body: big }
    })
    const opts = { maxBytes: 1024 }
    expect(await fetchSignaturePicture('https://x.example/told', fetcher, opts)).toEqual({ error: 'size' })
    expect(await fetchSignaturePicture('https://x.example/untold', fetcher, opts)).toEqual({ error: 'size' })
  })

  it('says it failed on an error status, a dead server or one that takes too long', async () => {
    const { fetcher } = web({
      'https://x.example/404': { status: 404, type: 'text/html', body: bytes('nope') },
      'https://x.example/slow': () =>
        new Promise<Response>((_, reject) => setTimeout(() => reject(new Error('aborted')), 50))
    })
    expect(await fetchSignaturePicture('https://x.example/404', fetcher)).toEqual({ error: 'failed' })
    expect(await fetchSignaturePicture('https://gone.example/', fetcher)).toEqual({ error: 'failed' })
    expect(await fetchSignaturePicture('https://x.example/slow', fetcher, { timeoutMs: 10 })).toEqual({
      error: 'failed'
    })
  })

  it('stops waiting when the time is up', async () => {
    const fetcher = ((_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      )) as typeof fetch
    expect(await fetchSignaturePicture('https://x.example/', fetcher, { timeoutMs: 20 })).toEqual({
      error: 'failed'
    })
  })
})
