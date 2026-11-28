import { useEffect, useState } from 'react'
import { talk, type DashboardItem, type DashboardWidget } from '@renderer/api/talk'
import { usePrefs } from '@renderer/store/prefs'

// Nextcloud's dashboard widgets in Today: important mail, Deck cards, tasks, recent files, whatever the
// server's apps offer, with your own choice from the web dashboard as the start.

/** What Today shows by itself already */
const COVERED = new Set(['spreed', 'calendar', 'user_status'])
const MAX_AGE = 10 * 60_000
const REFRESH = 5 * 60_000

export interface Dashboard {
  /** Widgets with items Hubbub can show, by id */
  widgets: Record<string, DashboardWidget>
  /** The user's widgets on the web dashboard, in order */
  layout: string[]
}

const cache = new Map<string, { at: number; value: Promise<Dashboard> }>()

export function loadDashboard(accountId: string): Promise<Dashboard> {
  const hit = cache.get(accountId)
  if (hit && Date.now() - hit.at < MAX_AGE) return hit.value
  const api = talk(accountId)
  const value = Promise.all([
    api.dashboardWidgets(),
    api.dashboardLayout().catch(() => ({ layout: [] }))
  ]).then(([all, { layout }]) => ({
    widgets: Object.fromEntries(Object.entries(all).filter(([, w]) => w.item_api_versions?.length)),
    layout
  }))
  value.catch(() => cache.delete(accountId))
  cache.set(accountId, { at: Date.now(), value })
  return value
}

/** The widgets Today shows for a server: chosen in Today, else those of the web dashboard */
export function chosenWidgets(d: Dashboard, chosen: string[] | undefined): string[] {
  const ids = chosen ?? d.layout.filter((id) => !COVERED.has(id))
  return ids.filter((id) => d.widgets[id])
}

export function useDashboard(accountId: string): {
  dashboard: Dashboard | null
  shown: string[]
  items: Record<string, { items: DashboardItem[]; empty?: string }>
} {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [items, setItems] = useState<Record<string, { items: DashboardItem[]; empty?: string }>>({})
  const chosen = usePrefs((s) => s.todayWidgets[accountId])
  const shown = dashboard ? chosenWidgets(dashboard, chosen) : []
  const key = shown.join(',')

  useEffect(() => {
    let current = true
    setDashboard(null)
    loadDashboard(accountId)
      .then((d) => current && setDashboard(d))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId])

  useEffect(() => {
    if (!key) return
    let current = true
    const load = (): void =>
      void talk(accountId)
        .widgetItems(key.split(','), 5)
        .then((r) => {
          if (!current) return
          setItems(
            Object.fromEntries(
              Object.entries(r).map(([id, w]) => [id, { items: w.items ?? [], empty: w.emptyContentMessage }])
            )
          )
        })
        .catch(() => undefined)
    load()
    const t = setInterval(load, REFRESH)
    return () => {
      current = false
      clearInterval(t)
    }
  }, [accountId, key])

  return { dashboard, shown, items }
}
