import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { pageInfo, type SettingsPage } from '@renderer/lib/settings-index'
import { BetaBadge } from '@renderer/components/common/BetaBadge'

// The parts every Settings page is made of: a setting's row, a section with its heading (the names are in
// lib/settings-index.ts, which the search uses too), rarely used settings under "More", and a link to a
// setting on another page.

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

/** A section of a page, with its heading and a line on what it's for; search jumps to it by its id */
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
  const key = pageInfo(page).sections.find((s) => s.id === id)?.title
  const title = key ? t(key) : id
  return (
    <section className="settings-section" data-section={id}>
      <h3 className="settings-subhead">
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
