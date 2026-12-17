import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { pageInfo, type SettingsPage } from '@renderer/lib/settings-index'
import { BetaBadge } from '@renderer/components/common/BetaBadge'

// The parts every Settings page is made of: a setting's row, a section with its heading (the names are in
// lib/settings-index.ts, which the search uses too), rarely used settings under "More", and a link to a
// setting on another page. A page split into sub-pages shows one at a time: its sections not on the
// sub-page shown aren't drawn (see SectionsShown).

export function Row({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

/**
 * A few choices side by side, the chosen one filled (a segmented switch): a radio group named by its
 * setting's title, arrow keys moving between the choices
 */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div
      className="setting-choice"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const step =
          e.key === 'ArrowRight' || e.key === 'ArrowDown'
            ? 1
            : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
              ? -1
              : 0
        if (!step) return
        e.preventDefault()
        const i = options.findIndex((o) => o.value === value)
        const next = options[(i + step + options.length) % options.length]
        onChange(next.value)
        ;(e.currentTarget.querySelector(`[data-value="${next.value}"]`) as HTMLElement | null)?.focus()
      }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          data-value={o.value}
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The sections of the page shown that are drawn (all when it isn't split), and whether there's only one */
export const SectionsShown = createContext<{ only: Set<string> | null; single: boolean }>({
  only: null,
  single: false
})

/** Whether a section of the page shown is drawn (on the sub-page shown) */
export const useSectionShown = (id: string): boolean => {
  const { only } = useContext(SectionsShown)
  return !only || only.has(id)
}

/**
 * A section of a page, with its heading and a line on what it's for; search jumps to it by its id. Alone on
 * a sub-page, the sub-page's title stands for its heading (kept, hidden, for jumping to it by its name).
 */
export function Section({
  page,
  id,
  intro,
  beta,
  children
}: {
  page: SettingsPage
  id: string
  intro?: ReactNode
  /** Marked Beta (see BetaBadge) */
  beta?: boolean
  children: ReactNode
}) {
  const { t } = useTranslation('settings')
  const { only, single } = useContext(SectionsShown)
  const key = pageInfo(page).sections.find((s) => s.id === id)?.title
  const title = key ? t(key) : id
  if (only && !only.has(id)) return null
  return (
    <section className="settings-section" data-section={id}>
      <h3 className="settings-subhead" hidden={single}>
        {title}
        {beta && <BetaBadge />}
      </h3>
      {intro && <p className="settings-intro">{intro}</p>}
      {children}
    </section>
  )
}

/** Settings few people change, folded away; a search for one of them opens it */
export function More({ children, label }: { children: ReactNode; label?: string }) {
  const { t } = useTranslation('settings')
  return (
    <details className="settings-more">
      <summary>{label ?? t('ui.moreOptions')}</summary>
      <div className="settings-more-body">{children}</div>
    </details>
  )
}

/** Opens a page of Settings, at a section and a setting in it */
export const SettingsNavContext = createContext<
  (page: SettingsPage, section?: string, title?: string) => void
>(() => {})

/** A link to a setting kept on another page */
export function GoTo({
  page,
  section,
  title,
  children
}: {
  page: SettingsPage
  section?: string
  title?: string
  children: ReactNode
}) {
  const go = useContext(SettingsNavContext)
  return (
    <button className="btn-link" onClick={() => go(page, section, title)}>
      {children}
    </button>
  )
}
