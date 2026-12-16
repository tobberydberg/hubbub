import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getVersion: () => '1.2.3', on: () => undefined, whenReady: () => new Promise(() => undefined) },
  session: { fromPartition: () => ({}), defaultSession: {} }
}))
vi.mock('./certificates', () => ({ withCertificateTrust: <T>(s: T) => s }))

const { placeSearch, placesFrom, placesAgent } = await import('./places')

// Shaped like Nominatim's answers (format=jsonv2&addressdetails=1)
const KUNGSGATAN = [
  {
    lat: '57.7055',
    lon: '11.9668',
    name: '',
    display_name: '12, Kungsgatan, Inom Vallgraven, Centrum, Göteborg, 411 19, Sverige',
    address: {
      house_number: '12',
      road: 'Kungsgatan',
      suburb: 'Inom Vallgraven',
      city: 'Göteborg',
      postcode: '411 19',
      country: 'Sverige',
      country_code: 'se'
    }
  },
  {
    lat: '59.3360',
    lon: '18.0640',
    display_name: 'Kungsgatan 12, Stockholm, Sverige',
    address: {
      house_number: '12',
      road: 'Kungsgatan',
      city: 'Stockholm',
      postcode: '111 43',
      country: 'Sverige'
    }
  }
]

const answer = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('placesFrom', () => {
  it('gives the street and number, and the rest of the address', () => {
    expect(placesFrom(KUNGSGATAN)).toEqual([
      {
        title: 'Kungsgatan 12',
        detail: '411 19 Göteborg, Sverige',
        address: 'Kungsgatan 12, 411 19 Göteborg, Sverige',
        lat: 57.7055,
        lon: 11.9668
      },
      {
        title: 'Kungsgatan 12',
        detail: '111 43 Stockholm, Sverige',
        address: 'Kungsgatan 12, 111 43 Stockholm, Sverige',
        lat: 59.336,
        lon: 18.064
      }
    ])
  })

  it('names a place by its name, with its street, and writes numbers first where that’s the custom', () => {
    const [p] = placesFrom([
      {
        lat: '40.0',
        lon: '-75.0',
        name: 'Example Hall',
        address: {
          house_number: '100',
          road: 'Main Street',
          town: 'Springfield',
          country: 'United States',
          country_code: 'us'
        }
      }
    ])
    expect(p).toMatchObject({ title: 'Example Hall', detail: '100 Main Street, Springfield, United States' })
  })

  it('falls back on the display name, and leaves out what isn’t a place', () => {
    expect(placesFrom([{ lat: '1', lon: '2', display_name: 'Somewhere, Some region, Someland' }])).toEqual([
      {
        title: 'Somewhere',
        detail: 'Some region, Someland',
        address: 'Somewhere, Some region, Someland',
        lat: 1,
        lon: 2
      }
    ])
    expect(placesFrom([{ lat: 'x', lon: '2', display_name: 'Bad' }, null, {}])).toEqual([])
    expect(placesFrom({ error: 'nope' })).toEqual([])
    // The same address twice is listed once, and never more than five
    const many = Array.from({ length: 8 }, (_, i) => ({
      lat: '1',
      lon: '2',
      display_name: `Place ${i % 7}, Land`
    }))
    expect(placesFrom(many)).toHaveLength(5)
    expect(placesFrom([KUNGSGATAN[0], KUNGSGATAN[0]])).toHaveLength(1)
  })
})

describe('placeSearch', () => {
  const setup = () => {
    let clock = 10_000
    const waits: number[] = []
    const fetch = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(answer(KUNGSGATAN)))
    const search = placeSearch({
      fetch,
      now: () => clock,
      wait: (ms) => {
        waits.push(ms)
        clock += ms
        return Promise.resolve()
      },
      agent: () => 'Hubbub/1.2.3 (macOS; +https://github.com/tobberydberg/hubbub)'
    })
    return { fetch, search, waits, tick: (ms: number) => (clock += ms) }
  }

  it('asks Nominatim for five places in the language given, saying who asks', async () => {
    const { fetch, search } = setup()
    const places = await search('  Kungsgatan   12 ', 'sv')
    expect(places).toHaveLength(2)
    const [url, init] = fetch.mock.calls[0]
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      q: 'Kungsgatan 12',
      format: 'jsonv2',
      addressdetails: '1',
      limit: '5',
      'accept-language': 'sv'
    })
    expect((init.headers as Record<string, string>)['User-Agent']).toMatch(/^Hubbub\/1\.2\.3 .*github/)
  })

  it('keeps answers, so the same search isn’t sent again', async () => {
    const { fetch, search } = setup()
    await search('Kungsgatan 12', 'sv')
    await search('kungsgatan 12', 'sv')
    expect(fetch).toHaveBeenCalledTimes(1)
    // Another language is another answer
    await search('Kungsgatan 12', 'en')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('sends at most one request a second, one after the other', async () => {
    const { fetch, search, waits, tick } = setup()
    await Promise.all([search('Street one', 'en'), search('Street two', 'en'), search('Street three', 'en')])
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(waits).toEqual([1000, 1000])
    tick(5000)
    await search('Street four', 'en')
    expect(waits).toHaveLength(2)
  })

  it('sends nothing for too little, and says when the service refuses', async () => {
    const { fetch, search } = setup()
    expect(await search('ab', 'en')).toEqual([])
    expect(await search(42, 'en')).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockResolvedValueOnce(answer({}, 429))
    await expect(search('Busy street', 'en')).rejects.toThrow('HTTP 429')
    // …and the next search still goes
    expect(await search('Calm street', 'xx-not a language')).toHaveLength(2)
    expect(new URL(fetch.mock.calls.at(-1)![0]).searchParams.get('accept-language')).toBe('en')
  })

  it('names Hubbub and its version', () => {
    expect(placesAgent()).toMatch(/^Hubbub\/1\.2\.3 \(\w+; \+https:\/\/github\.com\/tobberydberg\/hubbub\)$/)
  })
})
