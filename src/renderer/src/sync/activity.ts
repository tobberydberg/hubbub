import { t } from '@renderer/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { talk, type Activity, type ActivityFilter } from '@renderer/api/talk'
import { mergeActivities } from '@renderer/lib/activity'

// Nextcloud's Activity stream for the Activity view: what happened to your files, shares, calendars,
// comments and more, newest first, kept up to date while it's open.

const REFRESH_MS = 2 * 60_000
const PAGE = 40

/** Bumped when the push server says there is new activity, so an open view looks at once */
const usePulse = create<Record<string, number>>(() => ({}))

export function activityChanged(accountId: string): void {
  usePulse.setState((s) => ({ [accountId]: (s[accountId] ?? 0) + 1 }))
}

/** The server's filters (All, By others, Files, Calendar, …); null while loading, [] without the app */
export function useActivityFilters(accountId: string): ActivityFilter[] | null {
  const [filters, setFilters] = useState<ActivityFilter[] | null>(null)
  useEffect(() => {
    let alive = true
    setFilters(null)
    talk(accountId)
      .activityFilters()
      .then((f) => alive && setFilters([...f].sort((a, b) => a.priority - b.priority)))
      .catch(() => alive && setFilters([]))
    return () => {
      alive = false
    }
  }, [accountId])
  return filters
}

export interface ActivityList {
  items: Activity[]
  loading: boolean
  error: string | null
  /** Whether older ones may be left */
  more: boolean
  loadMore: () => void
}

export function useActivity(accountId: string, filter: string): ActivityList {
  const [items, setItems] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const pulse = usePulse((s) => s[accountId] ?? 0)
  const shown = useRef<Activity[]>([])
  const busy = useRef(false)
  /** Which list is shown, so that older ones for another filter are dropped */
  const showing = useRef('')

  const show = (next: Activity[]): void => {
    shown.current = next
    setItems(next)
  }

  // A new filter starts over
  useEffect(() => {
    showing.current = `${accountId}|${filter}`
    show([])
    setLoading(true)
    setError(null)
    setMore(false)
  }, [accountId, filter])

  // The newest page, merged with what is shown
  useEffect(() => {
    let alive = true
    const refresh = async (): Promise<void> => {
      const res = await talk(accountId).activity(filter, undefined, PAGE)
      if (!alive) return
      setLoading(false)
      if (res.status === 304) {
        if (!shown.current.length) setMore(false)
        return
      }
      if (!res.ok) {
        setError(
          res.status === 404 ? t('notices:activity.noApp') : (res.error ?? t('notices:activity.failed'))
        )
        return
      }
      setError(null)
      const page = res.data ?? []
      if (!shown.current.length) setMore(page.length >= PAGE)
      show(mergeActivities(page, shown.current))
    }
    void refresh()
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [accountId, filter, pulse])

  const loadMore = useCallback(() => {
    const last = shown.current[shown.current.length - 1]
    if (!last || busy.current) return
    busy.current = true
    setLoading(true)
    const list = showing.current
    void talk(accountId)
      .activity(filter, last.activity_id, PAGE)
      .then((res) => {
        if (showing.current !== list) return
        const page = res.ok && res.status !== 304 ? (res.data ?? []) : []
        setMore(page.length >= PAGE)
        if (page.length) show(mergeActivities(page, shown.current))
      })
      .finally(() => {
        busy.current = false
        setLoading(false)
      })
  }, [accountId, filter])

  return { items, loading, error, more, loadMore }
}
