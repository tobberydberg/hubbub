import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { groupByOwner, type OwnerGroup } from '@renderer/lib/calendar-owners'
import { usePrefs } from '@renderer/store/prefs'

// Calendars and task lists shared with you, under a heading per person who shared them, each heading
// folding its own away. Folding is remembered per server, with the sidebar's groups.

/** Whether a sidebar group (by its id) is folded on this server, and folding or unfolding it */
export function useGroupFolded(accountId: string, id: string): [boolean, () => void] {
  const folded = usePrefs((s) => !!s.calendarGroupsFolded[accountId]?.includes(id))
  const toggle = (): void => {
    const prefs = usePrefs.getState()
    const list = prefs.calendarGroupsFolded[accountId] ?? []
    prefs.set({
      calendarGroupsFolded: {
        ...prefs.calendarGroupsFolded,
        [accountId]: folded ? list.filter((x) => x !== id) : [...list, id]
      }
    })
  }
  return [folded, toggle]
}

export function SharedByOwner<T extends CalendarInfo>({
  accountId,
  part,
  items,
  render,
  folded
}: {
  accountId: string
  /** Keeps the calendars' and the task lists' folding apart */
  part: 'calendar' | 'tasks'
  items: T[]
  render: (item: T) => ReactNode
  /** What a folded heading is read out as: who, and how many it holds */
  folded: (name: string, count: number) => string
}) {
  const { i18n } = useTranslation()
  return (
    <>
      {groupByOwner(items, i18n.language).map((g) => (
        <Owner
          key={g.key}
          accountId={accountId}
          id={`${part === 'calendar' ? 'shared' : 'tasks-shared'}:${g.key}`}
          group={g}
          render={render}
          folded={folded}
        />
      ))}
    </>
  )
}

function Owner<T extends CalendarInfo>({
  accountId,
  id,
  group,
  render,
  folded: foldedLabel
}: {
  accountId: string
  id: string
  group: OwnerGroup<T>
  render: (item: T) => ReactNode
  folded: (name: string, count: number) => string
}) {
  const { t } = useTranslation('calendar')
  const [folded, toggle] = useGroupFolded(accountId, id)
  // Said in the window's language now, not the one it had when the list was read
  const name = group.federated ? t('calendar.shared.otherServer') : group.name
  const count = group.items.length
  return (
    <div className={`cal-owner${folded ? ' folded' : ''}`} role="group" aria-label={name}>
      <button
        className="cal-owner-toggle"
        aria-expanded={!folded}
        aria-label={folded ? foldedLabel(name, count) : undefined}
        title={name}
        onClick={toggle}
      >
        {folded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        <span className="cal-owner-name">{name}</span>
        {folded && <span className="cal-owner-count">({count})</span>}
      </button>
      {!folded && <div className="cal-owner-items">{group.items.map(render)}</div>}
    </div>
  )
}
