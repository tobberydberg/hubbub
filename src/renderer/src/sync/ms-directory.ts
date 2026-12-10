import { useEffect, useMemo, useState } from 'react'
import type { GraphRequest } from '@shared/microsoft'
import { nextcloud } from '@renderer/api/nextcloud'
import { t } from '@renderer/i18n'
import {
  directoryPerson,
  directoryRequest,
  peopleRequest,
  personOf,
  rankSuggestions,
  withDetails,
  type DirectoryPerson,
  type GraphPerson,
  type GraphUser
} from '@renderer/lib/ms-directory'
import { contactsOf } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { GraphError, graphGet, msAccountsOf } from './microsoft'

// The company directory of the Microsoft accounts that have it on: a page of everyone at a time, searched
// as you type, the people you work with, their pictures, and suggestions while writing mail and inviting
// people. Graph throttles busy apps: when it says to wait (429), nothing more is asked of it until then.

/** How long a search's answer is kept, so typing back and forth doesn't ask again */
const KEEP = 2 * 60_000
/** Waited after the last key before asking Graph */
const DEBOUNCE = 300
/** When Graph didn't say how long to wait */
const THROTTLE_WAIT = 10

const pausedUntil = new Map<string, number>()
const answers = new Map<string, { at: number; value: Promise<unknown> }>()

/** A request to Graph, unless it said to wait; a 429 makes the next ones wait */
async function ask<T>(ms: string, path: string, req: Pick<GraphRequest, 'query' | 'headers'>): Promise<T> {
  if ((pausedUntil.get(ms) ?? 0) > Date.now()) throw new GraphError(t('contacts:msPeople.throttled'), 429)
  try {
    return await graphGet<T>(ms, path, req.query, req.headers)
  } catch (err) {
    if (err instanceof GraphError && err.status === 429) {
      pausedUntil.set(ms, Date.now() + (err.retryAfter ?? THROTTLE_WAIT) * 1000)
      throw new GraphError(t('contacts:msPeople.throttled'), 429, err.retryAfter)
    }
    throw err
  }
}

/** The same request answered a moment ago gives the same answer */
function kept<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const had = answers.get(key)
  if (had && Date.now() - had.at < KEEP) return had.value as Promise<T>
  const value = fn()
  answers.set(key, { at: Date.now(), value })
  value.catch(() => answers.delete(key))
  if (answers.size > 300) answers.delete(answers.keys().next().value!)
  return value
}

export interface DirectoryPage {
  people: DirectoryPerson[]
  /** Graph's link to the next page */
  next?: string
  /** How many there are in all, as Graph counted */
  count?: number
}

/** A page of the directory: everyone by name, or those matching `query`; or the page after `next` */
export async function directoryPage(ms: string, query: string, next?: string): Promise<DirectoryPage> {
  const req = directoryRequest(query)
  const page = await ask<{ value?: GraphUser[]; '@odata.nextLink'?: string; '@odata.count'?: number }>(
    ms,
    next ?? '/users',
    next ? { headers: req.headers } : req
  )
  return {
    people: (page.value ?? []).map(directoryPerson).filter((p): p is DirectoryPerson => !!p),
    ...(page['@odata.nextLink'] ? { next: page['@odata.nextLink'] } : {}),
    ...(typeof page['@odata.count'] === 'number' ? { count: page['@odata.count'] } : {})
  }
}

/** The people you work with who match `query` (People.Read), best first */
export function workedWith(ms: string, query: string, top = 10): Promise<DirectoryPerson[]> {
  return kept(`${ms}|people|${top}|${query.trim().toLowerCase()}`, async () => {
    const page = await ask<{ value?: GraphPerson[] }>(ms, '/me/people', peopleRequest(query, top))
    return (page.value ?? []).map(personOf).filter((p): p is DirectoryPerson => !!p)
  })
}

/** Someone from the directory with what the People API knows of them (job title, office, phones) */
export async function personDetails(ms: string, person: DirectoryPerson): Promise<DirectoryPerson> {
  if (!person.email || person.workedWith) return person
  const known = await workedWith(ms, person.email, 5).catch(() => [])
  return withDetails(person, known)
}

const orgNames = new Map<string, Promise<string | null>>()

/** The organization's name, for "<Organization> directory" (null when it can't be read) */
export function orgName(ms: string): Promise<string | null> {
  let name = orgNames.get(ms)
  if (!name) {
    name = graphGet<{ value?: { displayName?: string | null }[] }>(ms, '/organization', {
      $select: 'displayName'
    })
      .then((r) => r.value?.[0]?.displayName?.trim() || null)
      .catch(() => {
        orgNames.delete(ms)
        return null
      })
    orgNames.set(ms, name)
  }
  return name
}

export function useOrgName(ms: string): string | null {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void orgName(ms).then((n) => current && setName(n))
    return () => {
      current = false
    }
  }, [ms])
  return name
}

const photos = new Map<string, string | null>()

/** Someone's picture from the directory (read through the main process, once), or null */
export function useDirectoryPhoto(ms: string, id: string, visible = true): string | null {
  const key = `${ms}/${id}`
  const [url, setUrl] = useState<string | null>(() => photos.get(key) ?? null)
  useEffect(() => {
    if (photos.has(key)) {
      setUrl(photos.get(key) ?? null)
      return
    }
    if (!visible) return
    let current = true
    void window.hubbub.microsoft
      .photo(ms, id)
      .then((u) => {
        photos.set(key, u)
        if (current) setUrl(u)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [key, ms, id, visible])
  return url
}

/** The user on the Nextcloud server with this address, if there's one (to chat or call with them) */
export async function serverUserByEmail(accountId: string, email: string): Promise<string | undefined> {
  const e = email.toLowerCase()
  const known = contactsOf(accountId).people.find(
    (p) => p.userId && p.emails.some((x) => x.value.toLowerCase() === e)
  )
  if (known) return known.userId
  const { users } = await nextcloud(accountId).users(email, 1, 10)
  return users.find((u) => u.email?.toLowerCase() === e)?.id
}

/**
 * Suggestions from the company directories kept with a server, as you type (after a pause): the people
 * you work with first, then the rest of the directory, each address once and none of `exclude`
 */
export function useMsSuggestions(
  serverId: string,
  query: string,
  exclude?: Set<string>,
  limit = 6
): { name?: string; email: string; title?: string }[] {
  const accounts = useMicrosoft((s) => s.accounts)
  const ids = useMemo(
    () =>
      msAccountsOf(serverId, 'directory')
        .map((a) => a.id)
        .join(','),
    // The accounts as they are now
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverId, accounts]
  )
  const [found, setFound] = useState<{ term: string; lists: DirectoryPerson[][] }>({ term: '', lists: [] })
  const term = query.trim()
  useEffect(() => {
    if (!ids || term.length < 2) return
    let current = true
    const timer = setTimeout(() => {
      const list = ids.split(',')
      void Promise.all([
        Promise.all(list.map((ms) => workedWith(ms, term, 8).catch(() => []))),
        Promise.all(
          list.map((ms) =>
            kept(`${ms}|users|${term.toLowerCase()}`, () => directoryPage(ms, term)).then(
              (p) => p.people.slice(0, 10),
              () => [] as DirectoryPerson[]
            )
          )
        )
      ]).then(
        ([people, directory]) => current && setFound({ term, lists: [people.flat(), directory.flat()] })
      )
    }, DEBOUNCE)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [ids, term])
  const excludeKey = [...(exclude ?? [])].join(',')
  return useMemo(
    () =>
      ids && found.term === term && term.length >= 2 ? rankSuggestions(found.lists, exclude, limit) : [],
    // `excludeKey` stands for `exclude`
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids, found, term, excludeKey, limit]
  )
}
