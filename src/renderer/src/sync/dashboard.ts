import { t } from '@renderer/i18n'
import { useEffect, useState } from 'react'
import { talk, type DashboardItem, type DashboardWidget } from '@renderer/api/talk'
import { usePrefs } from '@renderer/store/prefs'

// Nextcloud's dashboard widgets in Today: important mail, Deck cards, tasks, recent files, whatever the
// server's apps offer, with your own choice from the web dashboard as the start.

/** What Today shows by itself already */
const COVERED = new Set(['spreed', 'calendar', 'user_status'])
const MAX_AGE = 10 * 60_000
const REFRESH = 5 * 60_000
const failedText = (): string => t('notices:dashboard.failed')

type WidgetItems = Record<string, { items: DashboardItem[]; empty?: string }>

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
  items: WidgetItems
} {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [items, setItems] = useState<WidgetItems>({})
  const chosen = usePrefs((s) => s.todayWidgets[accountId])
  const shown = dashboard ? chosenWidgets(dashboard, chosen) : []
  const key = shown.join(',')
  // Widgets with only the first item API, which the second one leaves out (Recommended files)
  const v1 = shown.filter((id) => !dashboard?.widgets[id].item_api_versions?.includes(2)).join(',')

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
    const api = talk(accountId)
    const ids = key.split(',')
    const old = v1 ? v1.split(',') : []
    const fetch = async (): Promise<WidgetItems> => {
      const [v2Items, v1Items] = await Promise.all([
        ids.length > old.length ? api.widgetItems(ids, 5) : Promise.resolve(undefined),
        old.length ? api.widgetItemsV1(old, 5) : Promise.resolve(undefined)
      ])
      const result: WidgetItems = {}
      for (const [id, w] of Object.entries(v2Items ?? {}))
        result[id] = { items: w.items ?? [], empty: w.emptyContentMessage }
      for (const [id, list] of Object.entries(v1Items ?? {}))
        result[id] = { items: Array.isArray(list) ? list : [] }
      // A widget the server didn't answer for (an app turned off meanwhile) shows as empty, not loading
      for (const id of ids) result[id] ??= { items: [] }
      return result
    }
    const load = (): void =>
      void fetch()
        .then((r) => current && setItems(r))
        .catch(() => {
          // What was loaded before stays; only cards still loading say it failed
          if (current)
            setItems((was) => ({
              ...Object.fromEntries(ids.map((id) => [id, { items: [], empty: failedText() }])),
              ...was
            }))
        })
    load()
    const t = setInterval(load, REFRESH)
    return () => {
      current = false
      clearInterval(t)
    }
  }, [accountId, key, v1])

  return { dashboard, shown, items }
}
