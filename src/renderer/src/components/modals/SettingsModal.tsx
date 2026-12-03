import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bell,
  Blocks,
  CalendarDays,
  Info,
  Mail,
  MessageSquare,
  Monitor,
  Palette,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserRound
} from 'lucide-react'
import {
  SETTINGS_PAGES,
  pageInfo,
  resolveSettingsTarget,
  type SettingsPage,
  type SettingsTarget
} from '@renderer/lib/settings-index'
import { Modal } from '../common/Modal'
import { AiSettings } from './AiSettings'
import { FeatureSettings } from './FeatureSettings'
import { AccountsPage } from './settings/AccountsPage'
import { CalendarPage } from './settings/CalendarPage'
import { AppearancePage, ChatPage, NotificationsPage } from './settings/GeneralPages'
import { MailPage } from './settings/MailPage'
import { AboutPage, AdvancedPage, DesktopPage, SearchPage } from './settings/SystemPages'
import { Section, SettingsNavContext } from './settings/ui'

// Settings: pages by what you think about (Accounts, Appearance, Notifications, Mail, …), each in
// sections with a heading. Other places open Settings at a page and section (opening "More" when the
// setting is folded away there); the tabs Settings had before still work (see lib/settings-index.ts).

const ICONS: Record<SettingsPage, React.ReactNode> = {
  accounts: <UserRound size={16} />,
  features: <Blocks size={16} />,
  appearance: <Palette size={16} />,
  notifications: <Bell size={16} />,
  chat: <MessageSquare size={16} />,
  mail: <Mail size={16} />,
  calendar: <CalendarDays size={16} />,
  search: <Search size={16} />,
  ai: <Sparkles size={16} />,
  desktop: <Monitor size={16} />,
  advanced: <SlidersHorizontal size={16} />,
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
  const start = resolveSettingsTarget(initialTab, initialSection)
  const [page, setPage] = useState<SettingsPage>(start.page)
  const [target, setTarget] = useState<Target | null>(
    start.section ? { section: start.section, at: Date.now() } : null
  )
  const panel = useRef<HTMLDivElement>(null)

  const go = useCallback((next: SettingsPage, section?: string, title?: string) => {
    setPage(next)
    setTarget({ section, title, at: Date.now() })
  }, [])

  // A new page starts at its top
  useEffect(() => {
    panel.current?.closest('.modal-body')?.scrollTo({ top: 0 })
  }, [page])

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

  return (
    <Modal title="Settings" onClose={onClose} size="large">
      <SettingsNavContext.Provider value={go}>
        <div className="settings-layout">
          <nav className="settings-nav">
            {SETTINGS_PAGES.map((p) => (
              <button key={p.id} className={page === p.id ? 'active' : ''} onClick={() => go(p.id)}>
                {ICONS[p.id]}
                {p.label}
              </button>
            ))}
          </nav>
          <div className="settings-panel" ref={panel}>
            <h2 className="settings-page-title">{pageInfo(page).label}</h2>
            <Page page={page} onClose={onClose} />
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
