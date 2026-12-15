import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Ellipsis, Plus, Settings } from 'lucide-react'
import { dockRoom, dockSplit, keptUnderMore, topDockRoom } from '@renderer/lib/rail'
import { initials } from '@renderer/lib/messages'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { useThreadPrefs } from '@renderer/store/threads'
import { selectAccount } from '@renderer/sync/actions'
import { accountTotals } from '@renderer/sync/engine'
import { anchorFrom, Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { useRovingList } from '../common/roving'
import { ErrorBoundary } from '../common/ErrorBoundary'
import { DockMore, RailButton, RailMenu, useRailMoves, type RailMenuState } from './RailParts'
import { countText, hubParts, openHubPart, ServerStatus, useHubs, useRailItems } from './rail-items'
import { useSidebarHidden } from './SidebarToggle'
import { SwitcherSlot } from './SidebarHead'
import { ServerMenuItems } from './Sidebar'

// The "Dock under the sidebar" style of the left bar: no bar at the far left. The server shown and its
// switcher sit at the top of the sidebar, its apps in a dock at the bottom: the first that fit at the
// sidebar's width (in the order you dragged them into), the rest under More. With the sidebar hidden, the
// switcher and the dock move into the top bar, next to the sidebar button.
// From the keyboard: the dock is a toolbar, ← → between its buttons, Alt+← → (or the right-click menu)
// to move one.

const isMac = window.hubbub.platform === 'darwin'

/** Whether the dock style is chosen */
export const useDockStyle = (): boolean => usePrefs((s) => s.railStyle === 'dock')

/**
 * The sidebar in the dock style: the switcher above it (in place of the sidebar's own header, whose buttons
 * go beside it), the dock under it
 */
export function SideColumn({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const hasAccount = useApp((s) => !!s.activeAccountId)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <div className="side-column">
      {hasAccount && (
        <ErrorBoundary part="The server list" label={t('parts.serverList')} size="button">
          <ServerSwitcher slot={setSlot} />
        </ErrorBoundary>
      )}
      <SwitcherSlot.Provider value={hasAccount ? slot : null}>{children}</SwitcherSlot.Provider>
      {hasAccount && (
        <ErrorBoundary part="The server list" label={t('parts.serverList')} size="button">
          <Dock variant="dock" />
        </ErrorBoundary>
      )}
    </div>
  )
}

/** Whether a server other than the one shown has something unread, or for you */
function useOthers(activeId: string | null): { mentions: number; unread: boolean } {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  // The badges count unread threads too, which change with what's loaded and read
  useApp((s) => s.chats)
  useThreadPrefs((s) => s.seen)
  let mentions = 0
  let unread = false
  for (const id of order) {
    const a = accounts[id]
    if (!a || id === activeId) continue
    const totals = accountTotals(a)
    mentions += totals.mentions
    unread ||= totals.unread
  }
  return { mentions, unread }
}

/** A server's (or a Microsoft account's) round avatar */
function ServerAvatar({ color, name, size }: { color: string; name: string; size: number }) {
  return (
    <span className="switcher-avatar" style={{ background: color, width: size, height: size }}>
      {initials(name)}
    </span>
  )
}

/**
 * The server shown, with its avatar, name and address; it opens the list of your servers (and the Microsoft
 * accounts shown as hubs) to switch to another. `compact`: only the avatar, in the top bar.
 */
export function ServerSwitcher({
  compact = false,
  slot
}: {
  compact?: boolean
  /** Where the sidebar's header buttons go, beside it */
  slot?: (el: HTMLElement | null) => void
}) {
  const { t } = useTranslation()
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const activeId = useApp((s) => s.activeAccountId)
  const hubId = useMicrosoft((s) => s.hub)
  const hubs = useHubs()
  const others = useOthers(hubId ? null : activeId)
  const [menu, setMenu] = useState<Anchor | null>(null)
  const active = activeId ? accounts[activeId] : undefined
  if (!active) return null
  const hub = hubs.find((h) => h.id === hubId)
  const name = hub ? hub.name : active.info.label
  const address = hub ? `Microsoft · ${hub.email}` : active.info.serverUrl.replace(/^https?:\/\//, '')
  const color = hub ? hub.color : active.info.color
  const label = t('rail.switchServer', { server: name })

  return (
    <div className={compact ? 'top-switcher' : 'side-switcher'}>
      <button
        className="switcher-btn"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={label}
        title={compact ? `${name} — ${address}` : undefined}
        onClick={(e) => setMenu(menu ? null : anchorFrom(e.currentTarget))}
      >
        <ServerAvatar color={color} name={name} size={compact ? 24 : 30} />
        {!compact && (
          <span className="switcher-text">
            <span className="switcher-name">{name}</span>
            <span className="switcher-address">{address}</span>
          </span>
        )}
        {others.mentions > 0 ? (
          <span
            className="rail-badge alert inline"
            title={t('rail.mentionsElsewhere', { count: others.mentions })}
          >
            {countText(others.mentions)}
          </span>
        ) : (
          others.unread && <span className="rail-dot inline" title={t('rail.unreadElsewhere')} />
        )}
        <ChevronDown size={14} className="switcher-chevron" />
      </button>
      {slot && <div className="switcher-actions" ref={slot} />}
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)} className="switcher-menu">
          <MenuTitle>{t('rail.servers')}</MenuTitle>
          {order.map((id, i) => {
            const a = accounts[id]
            if (!a) return null
            return (
              <MenuItem
                key={id}
                icon={
                  <span className="switcher-menu-avatar">
                    <ServerAvatar color={a.info.color} name={a.info.label} size={24} />
                    <ServerStatus a={a} />
                  </span>
                }
                label={<ServerLabel a={a} />}
                hint={i < 9 ? `${isMac ? '⌘' : 'Ctrl+'}${i + 1}` : undefined}
                checked={id === activeId && !hub}
                onClick={() => {
                  setMenu(null)
                  if (hubId) useMicrosoft.setState({ hub: null })
                  selectAccount(id)
                }}
              />
            )
          })}
          {hubs.map((h) => (
            <MenuItem
              key={h.id}
              icon={<ServerAvatar color={h.color} name={h.name} size={24} />}
              label={
                <span className="switcher-menu-text">
                  <span>{h.name}</span>
                  <span className="switcher-menu-address">Microsoft · {h.email}</span>
                </span>
              }
              checked={h.id === hubId}
              onClick={() => {
                setMenu(null)
                const first = hubParts(h)[0]
                if (first) openHubPart(h, first)
              }}
            />
          ))}
          <MenuSeparator />
          <MenuItem
            icon={<Settings size={18} />}
            label={t('header.serverSettings')}
            onClick={() => {
              setMenu(null)
              setApp({ modal: { type: 'server-settings', accountId: active.info.id } })
            }}
          />
          <MenuItem
            icon={<Plus size={18} />}
            label={t('header.addAnotherServer')}
            onClick={() => {
              setMenu(null)
              setApp({ modal: { type: 'add-server' } })
            }}
          />
          {/* What the sidebar's own header menu offered, which this replaces */}
          {!hub && (
            <>
              <MenuSeparator />
              <ServerMenuItems account={active} onDone={() => setMenu(null)} />
            </>
          )}
        </Menu>
      )}
    </div>
  )
}

/** A server in the switcher: its name and address, and what's unread or for you there */
function ServerLabel({ a }: { a: AccountState }) {
  const { t } = useTranslation()
  const { mentions, unread } = accountTotals(a)
  return (
    <span className="switcher-menu-text">
      <span>
        {a.info.label}
        {mentions > 0 ? (
          <span className="rail-badge alert inline" title={t('rail.mentions', { count: mentions })}>
            {countText(mentions)}
          </span>
        ) : (
          unread && <span className="rail-dot inline" />
        )}
      </span>
      <span className="switcher-menu-address">{a.info.serverUrl.replace(/^https?:\/\//, '')}</span>
    </span>
  )
}

/** The window's width, as it changes */
function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const on = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return width
}

/**
 * The dock: at the bottom of the sidebar (as many as its width has room for), or in the top bar while the
 * sidebar is hidden (a few, more in a wider window); More has the rest
 */
function Dock({ variant }: { variant: 'dock' | 'top' }) {
  const { t } = useTranslation()
  const a = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId] : undefined))
  const items = useRailItems(a)
  const placed = usePrefs((s) => s.railPlaced)
  const root = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const windowWidth = useWindowWidth()
  const [menu, setMenu] = useState<RailMenuState | null>(null)
  const [moreAt, setMoreAt] = useState<Anchor | null>(null)
  const roving = useRovingList({ item: '.dock-btn', current: '.dock-btn.on', grid: true })
  // The room the sidebar's width leaves (it changes as the sidebar is dragged wider or narrower)
  useLayoutEffect(() => {
    const el = root.current
    if (!el || variant !== 'dock') return
    const measure = (): void => {
      const style = getComputedStyle(el)
      setWidth(el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [variant])
  const shown = items.map((i) => i.id)
  const room = variant === 'top' ? topDockRoom(windowWidth) : dockRoom(width)
  const { dock, more } = dockSplit(shown, room, keptUnderMore(placed))
  const split = { shown, on: dock, more }
  const moves = useRailMoves(a?.info.id ?? '', 'dock', split, () => root.current)
  if (!a) return null
  const underMore = items.filter((i) => more.includes(i.id))
  const onMenu = (e: MouseEvent, item: RailMenuState['item']): void => {
    e.preventDefault()
    e.stopPropagation()
    setMoreAt(null)
    setMenu({ anchor: { x: e.clientX, y: e.clientY }, item })
  }

  return (
    <>
      <div
        className={variant === 'top' ? 'top-dock' : `rail-dock${moves.dragging ? ' dragging' : ''}`}
        role="toolbar"
        aria-orientation="horizontal"
        aria-label={t('rail.buttons', { server: a.info.label, count: shown.length })}
        ref={(el) => {
          roving.ref(el)
          root.current = el
        }}
        onKeyDown={roving.onKeyDown}
        onContextMenu={(e) => onMenu(e, null)}
      >
        {items
          .filter((i) => dock.includes(i.id))
          .map((i) => (
            <RailButton
              key={i.id}
              item={i}
              variant={variant}
              drag={i.fixed ? undefined : moves.drag(i.id)}
              onMenu={onMenu}
            />
          ))}
        {underMore.length > 0 && (
          <button
            className={`server-mode dock-btn rail-more-btn${underMore.some((i) => i.on) ? ' on' : ''}`}
            aria-haspopup="menu"
            aria-expanded={!!moreAt}
            title={t('rail.more')}
            aria-label={t('rail.moreLabel', { count: underMore.length })}
            onClick={(e) => {
              if (moreAt) return setMoreAt(null)
              // Under it in the top bar; at the bottom of the sidebar it opens upwards, over the sidebar
              setMoreAt(anchorFrom(e.currentTarget, variant === 'top' ? 'left' : 'right'))
            }}
          >
            <span className="server-mode-icon">
              <Ellipsis size={variant === 'top' ? 17 : 19} />
              {underMore.some((i) => i.badge?.alert) && <span className="rail-dot alert" />}
            </span>
          </button>
        )}
      </div>
      {moreAt && (
        <DockMore anchor={moreAt} items={underMore} onClose={() => setMoreAt(null)} onMenu={onMenu} />
      )}
      {menu && (
        <RailMenu
          state={menu}
          accountId={a.info.id}
          serverUrl={a.info.serverUrl}
          style="dock"
          split={split}
          moves={moves}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}

/** In the top bar, next to the sidebar button: the switcher and the dock, while the dock's sidebar is hidden */
export function TopBarDock() {
  const dockStyle = useDockStyle()
  const hidden = useSidebarHidden()
  const hasAccount = useApp((s) => !!s.activeAccountId)
  if (!dockStyle || !hidden || !hasAccount) return null
  return (
    <>
      <ServerSwitcher compact />
      <Dock variant="top" />
    </>
  )
}
