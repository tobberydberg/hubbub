import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  Blocks,
  CalendarDays,
  FolderOpen,
  Info,
  Mail,
  MessageSquare,
  Monitor,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  LayoutGrid,
  UserRound,
  X
} from 'lucide-react'
import {
  SETTINGS_PAGES,
  pageInfo,
  resolveSettingsTarget,
  searchSettings,
  type SettingEntry,
  type SettingsPage,
  type SettingsTarget
} from '@renderer/lib/settings-index'
import { Modal } from '../common/Modal'
import { AiSettings } from './AiSettings'
import { FeatureSettings } from './FeatureSettings'
import { AccountsPage } from './settings/AccountsPage'
import { CalendarPage } from './settings/CalendarPage'
import { FilesPage } from './settings/FilesPage'
import { AppearancePage, ChatPage, NotificationsPage } from './settings/GeneralPages'
import { MailPage } from './settings/MailPage'
import { MicrosoftPage } from './MicrosoftSettings'
import { AboutPage, AdvancedPage, DesktopPage, SearchPage } from './settings/SystemPages'
import { Section, SettingsNavContext } from './settings/ui'

// Settings: pages by what you think about (Accounts, Appearance, Notifications, Mail, …), each in
// sections with a heading; a search over every setting by its name and the words it may be looked for by,
// which jumps to it (opening "More" when it's folded away there). Other places open Settings at a page and
// section; the tabs Settings had before still work (see lib/settings-index.ts).

const isMac = window.hubbub.platform === 'darwin'

const ICONS: Record<SettingsPage, React.ReactNode> = {
  accounts: <UserRound size={16} />,
  features: <Blocks size={16} />,
  appearance: <Palette size={16} />,
  notifications: <Bell size={16} />,
  chat: <MessageSquare size={16} />,
  mail: <Mail size={16} />,
  calendar: <CalendarDays size={16} />,
  files: <FolderOpen size={16} />,
  search: <Search size={16} />,
  ai: <Sparkles size={16} />,
  desktop: <Monitor size={16} />,
  advanced: <SlidersHorizontal size={16} />,
  microsoft: <LayoutGrid size={16} />,
  about: <Info size={16} />
}

/** A setting to show: its section, and the setting in it by name */
interface Target {
  section?: string
  title?: string
  /** A new jump each time, also to the same place */
  at: number
}

/** For comparing names as shown with names as indexed */
const plain = (s: string): string => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase()

/** The element for a setting on the page shown: its row, else its section; null while it isn't there yet */
function findTarget(root: HTMLElement, target: Target): HTMLElement | null {
  const section = target.section
    ? root.querySelector<HTMLElement>(`[data-section="${CSS.escape(target.section)}"]`)
    : null
  if (!target.title) return section
  const want = plain(target.title)
  const scope = section ?? root
  const heading = scope.querySelector<HTMLElement>(':scope > .settings-subhead')
  if (section && heading && plain(heading.textContent ?? '') === want) return section
  const title = [...scope.querySelectorAll<HTMLElement>('.sr-title')].find((t) =>
    plain(t.textContent ?? '').startsWith(want)
  )
  return title?.closest<HTMLElement>('.setting-row, .mail-identities') ?? title ?? null
}

export function SettingsModal({
  onClose,
  initialTab,
  initialSection
}: {
  onClose: () => void
  initialTab?: SettingsTarget
  initialSection?: string
}) {
  const { t, i18n } = useTranslation(['settings', 'common'])
  const start = resolveSettingsTarget(initialTab, initialSection)
  const [page, setPage] = useState<SettingsPage>(start.page)
  const [target, setTarget] = useState<Target | null>(
    start.section ? { section: start.section, at: Date.now() } : null
  )
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  // Searched in the window's language and in English; again when the language changes
  const language = i18n.language
  const results = useMemo(() => (language ? searchSettings(query, isMac) : []), [query, language])

  const go = useCallback((next: SettingsPage, section?: string, title?: string) => {
    setQuery('')
    setPage(next)
    setTarget({ section, title, at: Date.now() })
  }, [])

  // A new page starts at its top
  useEffect(() => {
    panel.current?.closest('.modal-body')?.scrollTo({ top: 0 })
  }, [page, query])

  // Show the setting: wait for it (some load from the server), open what folds it away, scroll and flash it
  useEffect(() => {
    if (!target || (!target.section && !target.title)) return
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    let flash: ReturnType<typeof setTimeout> | undefined
    const show = (): void => {
      const root = panel.current
      const found = root && findTarget(root, target)
      // A row not there after a while (its server is slow): its section will do
      const el = found ?? (tries > 15 && root ? findTarget(root, { ...target, title: undefined }) : null)
      if (!el) {
        if (tries++ < 25) timer = setTimeout(show, 100)
        return
      }
      for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true
      el.scrollIntoView({ block: el.matches('.settings-section') ? 'start' : 'center' })
      if (el.matches('.settings-section')) return
      el.classList.add('settings-flash')
      flash = setTimeout(() => el.classList.remove('settings-flash'), 1600)
    }
    timer = setTimeout(show, 0)
    return () => {
      clearTimeout(timer)
      if (flash) clearTimeout(flash)
    }
  }, [target, page])

  const onSearchKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape' && query) {
      e.stopPropagation()
      setQuery('')
    } else if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, results.length - 1))
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && results[active]) {
      const r = results[active]
      go(r.page, r.section, t(r.title))
    }
  }

  return (
    <Modal title={t('common:settings')} onClose={onClose} size="large">
      <SettingsNavContext.Provider value={go}>
        <div className="settings-layout">
          <nav className="settings-nav">
            <label className="settings-search">
              <Search size={14} />
              <input
                className="input"
                placeholder={t('find.placeholder')}
                aria-label={t('find.placeholder')}
                value={query}
                autoFocus
                spellCheck={false}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(0)
                }}
                onKeyDown={onSearchKey}
              />
              {query && (
                <button
                  className="settings-search-clear"
                  aria-label={t('find.clear')}
                  onClick={() => setQuery('')}
                >
                  <X size={13} />
                </button>
              )}
            </label>
            {SETTINGS_PAGES.map((p) => (
              <button key={p.id} className={!query && page === p.id ? 'active' : ''} onClick={() => go(p.id)}>
                {ICONS[p.id]}
                {t(p.label)}
              </button>
            ))}
          </nav>
          <div className="settings-panel" ref={panel}>
            {query ? (
              <SearchResults query={query} results={results} active={active} onChoose={go} />
            ) : (
              <>
                <h2 className="settings-page-title">{t(pageInfo(page).label)}</h2>
                <Page page={page} onClose={onClose} />
              </>
            )}
          </div>
        </div>
      </SettingsNavContext.Provider>
    </Modal>
  )
}

function Page({ page, onClose }: { page: SettingsPage; onClose: () => void }) {
  switch (page) {
    case 'accounts':
      return <AccountsPage />
    case 'microsoft':
      return <MicrosoftPage />
    case 'features':
      return (
        <Section page="features" id="parts">
          <FeatureSettings />
        </Section>
      )
    case 'appearance':
      return <AppearancePage />
    case 'notifications':
      return <NotificationsPage />
    case 'chat':
      return <ChatPage />
    case 'mail':
      return <MailPage />
    case 'calendar':
      return <CalendarPage />
    case 'files':
      return <FilesPage />
    case 'search':
      return <SearchPage />
    case 'ai':
      return (
        <Section page="ai" id="server-ai">
          <AiSettings onClose={onClose} />
        </Section>
      )
    case 'desktop':
      return <DesktopPage />
    case 'advanced':
      return <AdvancedPage />
    case 'about':
      return <AboutPage />
  }
}

function SearchResults({
  query,
  results,
  active,
  onChoose
}: {
  query: string
  results: SettingEntry[]
  active: number
  onChoose: (page: SettingsPage, section?: string, title?: string) => void
}) {
  const { t } = useTranslation('settings')
  if (!results.length)
    return <p className="settings-no-results">{t('find.noResults', { query: query.trim() })}</p>
  return (
    <div className="settings-results" role="listbox" aria-label={t('find.results')}>
      {results.map((r, i) => {
        const info = pageInfo(r.page)
        const sectionKey = info.sections.find((s) => s.id === r.section)?.title
        const title = t(r.title)
        const section = sectionKey && t(sectionKey)
        return (
          <button
            key={`${r.page}-${r.section}-${r.title}`}
            role="option"
            aria-selected={i === active}
            className={`settings-result${i === active ? ' active' : ''}`}
            onClick={() => onChoose(r.page, r.section, title)}
          >
            <span className="settings-result-title">{title}</span>
            <span className="settings-result-where">
              {t(info.label)}
              {section && section !== title ? ` → ${section}` : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
