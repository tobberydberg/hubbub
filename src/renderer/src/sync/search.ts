import { useEffect, useState } from 'react'
import type { ReferenceProvider, SearchProvider, UnifiedSearchEntry } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import { useApp } from '@renderer/store/app'

// Nextcloud's unified search (what its search bar finds: files, mails, contacts, messages, …) and the
// Smart Picker's providers, per server, kept for ten minutes.

const MAX_AGE = 10 * 60_000

function cached<T>(load: (accountId: string) => Promise<T>) {
  const cache = new Map<string, { at: number; value: Promise<T> }>()
  return (accountId: string): Promise<T> => {
    const hit = cache.get(accountId)
    if (hit && Date.now() - hit.at < MAX_AGE) return hit.value
    const value = load(accountId).catch((err: unknown) => {
      cache.delete(accountId)
      throw err
    })
    cache.set(accountId, { at: Date.now(), value })
    return value
  }
}

export const searchProviders = cached((id) =>
  talk(id)
    .searchProviders()
    .then((list) => [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))
)

export const referenceProviders = cached((id) =>
  talk(id)
    .referenceProviders()
    .then((list) => [...list].sort((a, b) => a.order - b.order))
)

function useLoaded<T>(accountId: string | undefined, load: (id: string) => Promise<T>): T | undefined {
  const [value, setValue] = useState<{ accountId: string; value: T } | null>(null)
  useEffect(() => {
    if (!accountId) return
    let current = true
    load(accountId)
      .then((v) => current && setValue({ accountId, value: v }))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, load])
  return value && value.accountId === accountId ? value.value : undefined
}

export const useSearchProviders = (accountId: string | undefined): SearchProvider[] | undefined =>
  useLoaded(accountId, searchProviders)

export const useReferenceProviders = (accountId: string | undefined): ReferenceProvider[] | undefined =>
  useLoaded(accountId, referenceProviders)

/** A result's link as a full address (some providers give it relative to the server) */
export function entryUrl(accountId: string, e: UnifiedSearchEntry): string {
  if (/^https?:\/\//i.test(e.resourceUrl)) return e.resourceUrl
  const server = useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''
  return `${server}${e.resourceUrl.startsWith('/') ? '' : '/'}${e.resourceUrl}`
}

/** Searches one provider; an empty list when it fails */
export async function searchIn(
  accountId: string,
  provider: string,
  filters: Record<string, string | number | undefined>,
  requestId?: string
): Promise<{ entries: UnifiedSearchEntry[]; cursor: number | string | null }> {
  const r = await talk(accountId).search(provider, filters, requestId)
  return { entries: r.entries ?? [], cursor: r.isPaginated ? r.cursor : null }
}

/** Searches a provider as the query is typed (after a short pause), dropping answers that came too late */
export function useSearch(
  accountId: string,
  provider: string | null,
  term: string,
  extra: Record<string, string | number | undefined> = {}
): { entries: UnifiedSearchEntry[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{
    entries: UnifiedSearchEntry[]
    loading: boolean
    error: string | null
  }>({
    entries: [],
    loading: false,
    error: null
  })
  const key = JSON.stringify(extra)
  useEffect(() => {
    if (!provider || term.trim().length < 2) {
      setState({ entries: [], loading: false, error: null })
      return
    }
    let current = true
    setState((s) => ({ ...s, loading: true, error: null }))
    const t = setTimeout(() => {
      searchIn(accountId, provider, { term: term.trim(), limit: 10, ...extra })
        .then((r) => current && setState({ entries: r.entries, loading: false, error: null }))
        .catch(
          (err: unknown) =>
            current &&
            setState({ entries: [], loading: false, error: err instanceof Error ? err.message : String(err) })
        )
    }, 300)
    return () => {
      current = false
      clearTimeout(t)
    }
    // `key` stands for the extra filters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, provider, term, key])
  return state
}
