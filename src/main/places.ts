import { session } from 'electron'
import type { FoundPlace } from '@shared/ipc'
import { userAgent } from './http'

// Looking up an event's place by its address with OpenStreetMap's search (Nominatim), only when the user
// turned it on in Settings (what's typed then goes to openstreetmap.org). Its rules for the free service
// (https://operations.osmfoundation.org/policies/nominatim/) are kept: one request a second at most, a
// search only when asked (Enter or the button, never as you type), an identifying User-Agent, answers kept
// so the same search isn't sent again, and the attribution shown with the results.

type Handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => void
type Fetch = (url: string, init: RequestInit) => Promise<Response>

const ENDPOINT = 'https://nominatim.openstreetmap.org/search'
/** At least this long between two requests */
const GAP = 1000
/** Results per search */
const LIMIT = 5
/** Searches kept, and for how long */
const KEPT = 100
const KEEP_FOR = 24 * 3_600_000
/** How long a search may take */
const TIMEOUT = 15_000

/** Countries that write the house number before the street */
const NUMBER_FIRST = new Set(['us', 'ca', 'gb', 'ie', 'au', 'nz', 'fr', 'be', 'lu', 'in', 'za', 'sg'])

interface NominatimAddress {
  road?: string
  pedestrian?: string
  house_number?: string
  postcode?: string
  city?: string
  town?: string
  village?: string
  hamlet?: string
  municipality?: string
  suburb?: string
  country?: string
  country_code?: string
}

interface NominatimResult {
  lat?: string
  lon?: string
  name?: string
  display_name?: string
  address?: NominatimAddress
}

/** Nominatim's answer (format=jsonv2, addressdetails=1) as places: a name or street, and the rest */
export function placesFrom(json: unknown): FoundPlace[] {
  if (!Array.isArray(json)) return []
  const out: FoundPlace[] = []
  for (const r of json as NominatimResult[]) {
    const lat = Number(r?.lat)
    const lon = Number(r?.lon)
    if (!r || !Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const a = r.address ?? {}
    const road = a.road ?? a.pedestrian
    const street = road
      ? a.house_number
        ? NUMBER_FIRST.has(a.country_code ?? '')
          ? `${a.house_number} ${road}`
          : `${road} ${a.house_number}`
        : road
      : ''
    const town = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? a.suburb
    const locality = [a.postcode, town].filter(Boolean).join(' ')
    const name = r.name && r.name !== road && r.name !== a.house_number ? r.name.trim() : ''
    const fallback = (r.display_name ?? '').split(',').map((p) => p.trim())
    const title = name || street || fallback[0] || ''
    if (!title) continue
    const rest = [name ? street : '', locality, a.country].filter(Boolean)
    const detail = rest.length ? rest.join(', ') : fallback.slice(1).join(', ')
    const address = [title, detail].filter(Boolean).join(', ')
    if (out.some((p) => p.address === address)) continue
    out.push({ title, detail, address, lat, lon })
  }
  return out.slice(0, LIMIT)
}

/** The language for the answer: Hubbub's own (en, sv, …) */
const languageOf = (language: unknown): string =>
  typeof language === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language) ? language : 'en'

/**
 * A search that keeps Nominatim's rules: requests one after the other, a second apart, and answers kept for
 * a day. `fetch`, `now` and `wait` are the real ones in the app and stand-ins in tests.
 */
export function placeSearch(deps: {
  fetch: Fetch
  now?: () => number
  wait?: (ms: number) => Promise<void>
  agent?: () => string
}): (query: unknown, language?: unknown) => Promise<FoundPlace[]> {
  const now = deps.now ?? Date.now
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const kept = new Map<string, { at: number; places: FoundPlace[] }>()
  let last = -Infinity
  let queue: Promise<unknown> = Promise.resolve()

  const ask = async (q: string, lang: string): Promise<FoundPlace[]> => {
    const gap = last + GAP - now()
    if (gap > 0) await wait(gap)
    last = now()
    const url = new URL(ENDPOINT)
    url.searchParams.set('q', q)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('addressdetails', '1')
    url.searchParams.set('limit', String(LIMIT))
    url.searchParams.set('accept-language', lang)
    const res = await deps.fetch(url.toString(), {
      headers: { 'User-Agent': deps.agent?.() ?? 'Hubbub', Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT)
    })
    if (!res.ok) throw new Error(`OpenStreetMap: HTTP ${res.status}`)
    return placesFrom(await res.json())
  }

  return (query, language) => {
    const q = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : ''
    if (q.length < 3 || q.length > 200) return Promise.resolve([])
    const lang = languageOf(language)
    const key = `${lang}|${q.toLowerCase()}`
    const hit = kept.get(key)
    if (hit && now() - hit.at < KEEP_FOR) return Promise.resolve(hit.places)
    const next = queue.then(() => ask(q, lang))
    // One failure doesn't stop the searches after it
    queue = next.catch(() => undefined)
    return next.then((places) => {
      kept.delete(key)
      kept.set(key, { at: now(), places })
      while (kept.size > KEPT) kept.delete(kept.keys().next().value as string)
      return places
    })
  }
}

/** Hubbub, its version and where to find it, as Nominatim asks applications to say */
export const placesAgent = (): string =>
  userAgent().replace(/\)$/, '; +https://github.com/tobberydberg/hubbub)')

export function registerPlacesIpc(handle: Handle): void {
  // Its own session, in memory: no cookies kept, nothing shared with the accounts
  const search = placeSearch({
    fetch: (url, init) => session.fromPartition('hubbub-places').fetch(url, init),
    agent: placesAgent
  })
  handle('places:search', (query: string, language: string) => search(query, language))
}
