import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Bell,
  Blocks,
  CalendarDays,
  ChevronDown,
  ChevronRight,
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
import { isOn } from '@renderer/lib/features'
import {
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  pageInfo,
  searchSettings,
  type SettingEntry,
  type SettingsPage,
  type SettingsTarget
} from '@renderer/lib/settings-index'
import {
  openingPlace,
  pickSubPage,
  sectionsShown,
  subPageOf,
  subPagesShown,
  type SettingsPlaceKept,
  type SettingsShown
} from '@renderer/lib/settings-place'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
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
import { Section, SectionsShown, SettingsNavContext } from './settings/ui'

// Settings: pages by what you think about (Accounts, Appearance, Notifications, Mail, …), listed under
// headings, each in sections with a heading; the larger pages split into sub-pages, listed under the page
// while it's open, shown one at a time. A search over every setting by its name and the words it may be
// looked for by, which jumps to it (opening "More" when it's folded away there). Other places open Settings
// at a page and section; the tabs Settings had before still work (see lib/settings-index.ts). Otherwise it
// opens where it was left, scrolled as it was (see lib/settings-place.ts).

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

/** What decides which sections show: the parts switched on, and what the servers have */
function useSettingsShown(): SettingsShown {
  const mail = usePrefs((s) => isOn(s.features, 'mail'))
  const contacts = usePrefs((s) => isOn(s.features, 'contacts'))
  const tasks = usePrefs((s) => isOn(s.features, 'tasks'))
  const deck = useApp((s) =>
    s.accountOrder.some((id) => s.accounts[id]?.caps?.deck?.apiVersions?.includes('1.0'))
  )
  const account = useApp((s) => !!s.activeAccountId)
  return useMemo(() => ({ mail, contacts, tasks, deck, account }), [mail, contacts, tasks, deck, account])
}

/** Keeps where Settings is, for opening there again; with a page, the sub-page it's on */
function keepPlace(patch: Partial<SettingsPlaceKept>): void {
  const prefs = usePrefs.getState()
  const was = prefs.settingsPlace ?? { page: SETTINGS_PAGES[0].id }
  const next = { ...was, ...patch }
  if (patch.page && patch.sub) next.subs = { ...was.subs, [patch.page]: patch.sub }
  prefs.set({ settingsPlace: next })
}

/** What the user does to scroll, which ends putting the page back where it was */
const USER_SCROLL = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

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
  const shown = useSettingsShown()
  // Where it's asked to open, else where it was left
  const [start] = useState(() =>
    openingPlace(usePrefs.getState().settingsPlace, shown, initialTab, initialSection)
  )
  const [page, setPage] = useState<SettingsPage>(start.page)
  const [sub, setSub] = useState<string | undefined>(start.sub)
  const [target, setTarget] = useState<Target | null>(
    start.section ? { section: start.section, at: Date.now() } : null
  )
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  // Putting the page back where it was: underway, and how to stop it (a jump, or the user scrolling)
  const restoring = useRef(false)
  const stopRestoring = useRef<() => void>(() => {})
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Searched in the window's language and in English; again when the language changes
  const language = i18n.language
  const results = useMemo(() => (language ? searchSettings(query, isMac) : []), [query, language])

  // The sub-page shown: the one chosen while it's listed, else the page's first; and the sections on it
  const subs = useMemo(() => subPagesShown(page, shown), [page, shown])
  const current = subs.find((s) => s.id === sub) ?? subs[0]
  const sections = useMemo(
    () => (current ? sectionsShown(page, current, shown) : null),
    [page, current, shown]
  )
  const sectionsContext = useMemo(
    () => ({ only: sections && new Set(sections), single: sections?.length === 1 }),
    [sections]
  )
  const next = current && subs[subs.indexOf(current) + 1]

  /** Shows a page (at its sub-page with the section, else the one it was left on), and a setting on it */
  const go = useCallback(
    (to: SettingsPage, section?: string, title?: string, toSub?: string) => {
      stopRestoring.current()
      clearTimeout(saving.current)
      setQuery('')
      setPage(to)
      setSub(toSub ?? pickSubPage(to, shown, section, usePrefs.getState().settingsPlace?.subs?.[to]))
      setTarget(section || title ? { section, title, at: Date.now() } : null)
    },
    [shown]
  )

  // Kept as it changes; a new page or sub-page starts at its top (the first is where it was left)
  const place = current?.id
  const shownPlace = useRef({ page, place })
  useEffect(() => {
    const first = shownPlace.current.page === page && shownPlace.current.place === place
    shownPlace.current = { page, place }
    keepPlace({ page, sub: place, scroll: first ? (start.scroll ?? 0) : 0 })
    if (!first) panel.current?.scrollTo({ top: 0 })
    // The list shows where it is, also when it's longer than the window
    panel.current
      ?.closest('.settings-layout')
      ?.querySelector('.settings-nav-item.active')
      ?.scrollIntoView({ block: 'nearest' })
  }, [page, place, start.scroll])

  // Searching starts at the top of what's found, and stopping at the top of the page
  const searched = useRef(query)
  useEffect(() => {
    if (searched.current === query) return
    if (searched.current && !query) keepPlace({ scroll: 0 })
    searched.current = query
    panel.current?.scrollTo({ top: 0 })
  }, [query])

  // How far down the page is, kept a moment after scrolling stops, and when Settings closes
  const onScroll = (): void => {
    if (restoring.current || query) return
    clearTimeout(saving.current)
    saving.current = setTimeout(() => {
      saving.current = undefined
      if (panel.current) keepPlace({ scroll: Math.round(panel.current.scrollTop) })
    }, 250)
  }
  useLayoutEffect(() => {
    const el = panel.current
    return () => {
      if (!saving.current || !el) return
      clearTimeout(saving.current)
      keepPlace({ scroll: Math.round(el.scrollTop) })
    }
  }, [])

  // Back where it was left: again as what loads late (from the server) makes the page longer, until it's
  // there and stays put, the user scrolls, or a setting is jumped to
  useEffect(() => {
    const el = panel.current
    const want = start.scroll
    if (!el || !want || start.section) return
    restoring.current = true
    let tries = 0
    let steady = 0
    let height = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = (): void => {
      restoring.current = false
      clearTimeout(timer)
      for (const type of USER_SCROLL) el.removeEventListener(type, stop)
    }
    const put = (): void => {
      el.scrollTop = want
      const there = Math.abs(el.scrollTop - want) < 2
      steady = there && el.scrollHeight === height ? steady + 1 : 0
      height = el.scrollHeight
      if (steady >= 3 || ++tries > 50) return stop()
      timer = setTimeout(put, 100)
    }
    for (const type of USER_SCROLL) el.addEventListener(type, stop, { passive: true })
    stopRestoring.current = stop
    put()
    return stop
  }, [start])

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
      // A section first on its page: the page from its top, with its title
      if (el === root?.querySelector('[data-section]')) root.scrollTo({ top: 0 })
      else el.scrollIntoView({ block: el.matches('.settings-section') ? 'start' : 'center' })
      if (el.matches('.settings-section')) return
      el.classList.add('settings-flash')
      flash = setTimeout(() => el.classList.remove('settings-flash'), 1600)
    }
    timer = setTimeout(show, 0)
    return () => {
      clearTimeout(timer)
      if (flash) clearTimeout(flash)
    }
  }, [target, page, place])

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

  // Up and down through the list of pages and sub-pages
  const onListKey = (e: React.KeyboardEvent<HTMLElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.settings-nav-item')]
    const at = items.indexOf(e.target as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), items.length - 1)
    items[to].focus()
  }

  const info = pageInfo(page)
  return (
    <Modal title={t('common:settings')} onClose={onClose} size="large">
      <SettingsNavContext.Provider value={go}>
        <div className="settings-layout">
          <nav className="settings-nav" aria-label={t('nav.pages')}>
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
            <div className="settings-nav-list" onKeyDown={onListKey}>
              {SETTINGS_GROUPS.map((g) => (
                <div
                  key={g.id}
                  className="settings-nav-group"
                  role="group"
                  aria-labelledby={`settings-group-${g.id}`}
                >
                  <div className="settings-nav-heading" id={`settings-group-${g.id}`}>
                    {t(g.label)}
                  </div>
                  {g.pages.map((id) => {
                    const on = !query && page === id
                    const split = !!pageInfo(id).subPages
                    const open = on && split && subs.length > 0
                    return (
                      <Fragment key={id}>
                        <button
                          className={`settings-nav-item${on ? (split ? ' open' : ' active') : ''}`}
                          aria-current={on ? (split ? 'true' : 'page') : undefined}
                          aria-expanded={split ? open : undefined}
                          onClick={() => go(id)}
                        >
                          {ICONS[id]}
                          <span className="settings-nav-label">{t(pageInfo(id).label)}</span>
                          {split && (
                            <span className="settings-nav-chevron" aria-hidden="true">
                              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            </span>
                          )}
                        </button>
                        {open && (
                          <div className="settings-nav-subs">
                            {subs.map((s) => (
                              <button
                                key={s.id}
                                className={`settings-nav-item settings-nav-sub${s === current ? ' active' : ''}`}
                                aria-current={s === current ? 'page' : undefined}
                                onClick={() => go(id, undefined, undefined, s.id)}
                              >
                                {t(s.label)}
                              </button>
                            ))}
                          </div>
                        )}
                      </Fragment>
                    )
                  })}
                </div>
              ))}
            </div>
          </nav>
          <div className="settings-panel" ref={panel} onScroll={onScroll}>
            {query ? (
              <SearchResults query={query} results={results} active={active} onChoose={go} />
            ) : (
              <>
                {current && (
                  <p className="settings-crumbs">
                    {t(info.label)}
                    <ChevronRight size={12} aria-hidden="true" />
                    {t(current.label)}
                  </p>
                )}
                <h2 className="settings-page-title">{t(current?.label ?? info.label)}</h2>
                <SectionsShown.Provider value={sectionsContext}>
                  <Page page={page} onClose={onClose} />
                </SectionsShown.Provider>
                {next && (
                  <div className="settings-next">
                    <button className="btn-link" onClick={() => go(page, undefined, undefined, next.id)}>
                      {t('nav.next', { name: t(next.label) })}
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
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
        const subKey = subPageOf(r.page, r.section)?.label
        const title = t(r.title)
        const section = sectionKey && t(sectionKey)
        const sub = subKey && t(subKey)
        // Page › sub-page › section, the section only when it says more
        const where = [t(info.label), sub, section !== title && section !== sub && section]
        return (
          <button
            key={`${r.page}-${r.section}-${r.title}`}
            role="option"
            aria-selected={i === active}
            className={`settings-result${i === active ? ' active' : ''}`}
            onClick={() => onChoose(r.page, r.section, title)}
          >
            <span className="settings-result-title">{title}</span>
            <span className="settings-result-where">{where.filter(Boolean).join(' › ')}</span>
          </button>
        )
      })}
    </div>
  )
}
