import { ChevronRight, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { noSidebar, sidebarKey, sidebarPart, type SidebarPart } from '@renderer/lib/sidebar'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'

// Hiding and showing the left sidebar: the button in the top bar, the tab at the left edge while it's
// hidden, ⌘⇧D / Ctrl+Shift+D and View → Toggle Sidebar. Remembered per part (see lib/sidebar.ts), so Mail
// can have more room while the chat keeps its conversations.

const isMac = window.hubbub.platform === 'darwin'

/** The part on screen, whose sidebar the button hides; null without a server, or on Today (none to hide) */
function usePart(): SidebarPart | null {
  return useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a && !noSidebar(a.view) ? sidebarPart(a.view) : null
  })
}

/** Whether the sidebar of the part on screen is hidden (always on Today, which has none) */
export function useSidebarHidden(): boolean {
  const part = usePart()
  const none = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return !!a && noSidebar(a.view)
  })
  return usePrefs((s) => none || (part ? !!s.sidebarHidden[part] : false))
}

export function toggleSidebar(): void {
  const s = useApp.getState()
  const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
  if (!a || noSidebar(a.view)) return
  const part = sidebarPart(a.view)
  const prefs = usePrefs.getState()
  prefs.set({ sidebarHidden: { ...prefs.sidebarHidden, [part]: !prefs.sidebarHidden[part] } })
}

/** At the left end of the top bar */
export function SidebarToggleButton() {
  const { t } = useTranslation()
  const part = usePart()
  const hidden = useSidebarHidden()
  if (!part) return null
  return (
    <button
      className="gh-icon-btn sidebar-toggle"
      title={
        hidden ? t('sidebar.show', { key: sidebarKey(isMac) }) : t('sidebar.hide', { key: sidebarKey(isMac) })
      }
      aria-pressed={!hidden}
      onClick={toggleSidebar}
    >
      {hidden ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
    </button>
  )
}

/** At the left edge while the sidebar is hidden, to bring it back */
export function SidebarReveal() {
  const { t } = useTranslation()
  if (!usePart()) return null
  return (
    <div className="sidebar-resizer">
      <button
        className="sidebar-reveal"
        title={t('sidebar.show', { key: sidebarKey(isMac) })}
        aria-label={t('sidebar.showLabel')}
        onClick={toggleSidebar}
      >
        <ChevronRight size={14} />
      </button>
    </div>
  )
}
