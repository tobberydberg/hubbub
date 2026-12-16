import { useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, LayoutGrid, Plus, Settings } from 'lucide-react'
import { barSplit, placeMore, underMore as moreOf } from '@renderer/lib/rail'
import { initials } from '@renderer/lib/messages'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { useThreadPrefs } from '@renderer/store/threads'
import { reorderAccounts, selectAccount } from '@renderer/sync/actions'
import { accountTotals } from '@renderer/sync/engine'
import { Menu, MenuItem, MenuSeparator, type Anchor } from '../common/Menu'
import { announce } from '../common/a11y'
import { useRovingList } from '../common/roving'
import { MicrosoftRail } from './MicrosoftRail'
import { RailCall } from '../calls/RailCall'
import { BarMore, moveKey, RailButton, RailMenu, useRailMoves, type RailMenuState } from './RailParts'
import { countText, ServerStatus, useRailItems } from './rail-items'

// The left bar (the "Bar with names" style; the other is the dock under the sidebar, see SidebarDock): the
// apps of the server shown at the top in the order you dragged them into, with their names under them unless
// turned off, and More for those you put under it. At the bottom your servers as round avatars (and the
// Microsoft accounts shown as hubs of their own), with "+" to add one. With one server, the simple bar leaves
// out the server and "+": its badges go on Chat.
// From the keyboard: ↑ ↓ between the apps, Alt+↑ ↓ (or Move up and down in the right-click menu) move an app
// or a server as dragging does.

const shortcut = window.hubbub.platform === 'darwin' ? '⌘' : 'Ctrl+'

/** A server's unread dot, mention count, and whether it's connected, on its avatar */
export function ServerBadges({ a, status = true }: { a: AccountState; status?: boolean }) {
  const { t } = useTranslation()
  const { mentions, unread } = accountTotals(a)
  return (
    <>
      {unread && !mentions && <span className="rail-dot" />}
      {mentions > 0 && (
        <span className="rail-badge alert" title={t('rail.mentions', { count: mentions })}>
          {countText(mentions)}
        </span>
      )}
      {status && <ServerStatus a={a} />}
    </>
  )
}

/** The apps of the server shown (or the hub shown), and More */
function Apps({ a, simple }: { a: AccountState; simple: boolean }) {
  const { t } = useTranslation()
  const items = useRailItems(a, simple)
  const large = usePrefs((s) => s.railLarge)
  const labels = usePrefs((s) => s.railLabels)
  const railMore = usePrefs((s) => s.railMore)
  const placed = usePrefs((s) => s.railPlaced)
  const hub = items.some((i) => i.fixed)
  const shown = items.map((i) => i.id)
  const { bar, more } = hub ? { bar: shown, more: [] } : barSplit(shown, moreOf(railMore, placed))
  const split = { shown, on: bar, more }
  const root = useRef<HTMLDivElement | null>(null)
  const moves = useRailMoves(a.info.id, 'bar', split, () => root.current)
  const [menu, setMenu] = useState<RailMenuState | null>(null)
  const [moreAt, setMoreAt] = useState<Anchor | null>(null)
  const roving = useRovingList({ item: '.server-mode', current: '.server-mode.on' })
  const underMore = items.filter((i) => more.includes(i.id))
  const onMenu = (e: MouseEvent, item: RailMenuState['item']): void => {
    e.preventDefault()
    e.stopPropagation()
    setMoreAt(null)
    setMenu({ anchor: { x: e.clientX, y: e.clientY }, item })
  }
  const openMore = (el: HTMLElement): void => {
    const r = el.getBoundingClientRect()
    setMoreAt({ x: r.right + 6, y: r.top - 8, height: 0 })
  }

  return (
    <>
      <div
        className={`server-modes rail-apps${large ? ' large' : ''}${labels ? ' labels' : ''}${moves.dragging ? ' dragging' : ''}`}
        role="tablist"
        aria-orientation="vertical"
        aria-label={t('rail.buttons', { server: a.info.label, count: bar.length })}
        onContextMenu={(e) => onMenu(e, null)}
        ref={(el) => {
          roving.ref(el)
          root.current = el
        }}
        onKeyDown={roving.onKeyDown}
      >
        {items
          .filter((i) => bar.includes(i.id))
          .map((i) => (
            <RailButton
              key={i.id}
              item={i}
              variant="bar"
              large={large}
              labels={labels}
              drag={i.fixed ? undefined : moves.drag(i.id)}
              onMenu={onMenu}
            />
          ))}
      </div>
      {underMore.length > 0 && (
        <div className={`server-modes rail-more-slot${large ? ' large' : ''}${labels ? ' labels' : ''}`}>
          <button
            className={`server-mode rail-more-btn${underMore.some((i) => i.on) ? ' on' : ''}`}
            aria-haspopup="menu"
            aria-expanded={!!moreAt}
            title={labels ? undefined : t('rail.more')}
            aria-label={t('rail.moreLabel', { count: underMore.length })}
            onClick={(e) => (moreAt ? setMoreAt(null) : openMore(e.currentTarget))}
            onContextMenu={(e) => onMenu(e, null)}
          >
            <span className="server-mode-icon">
              <LayoutGrid size={large ? 23 : 17} strokeWidth={1.75} />
              {underMore.some((i) => i.badge?.alert) && <span className="rail-dot alert" />}
            </span>
            {labels && <span className="server-mode-label">{t('rail.more')}</span>}
          </button>
        </div>
      )}
      {moreAt && (
        <BarMore
          anchor={moreAt}
          items={underMore}
          onClose={() => setMoreAt(null)}
          onMenu={onMenu}
          onPin={(id) => {
            const prefs = usePrefs.getState()
            prefs.set(placeMore(prefs.railMore, prefs.railPlaced, id, false))
            announce(t('rail.movedToBar'))
            if (underMore.length <= 1) setMoreAt(null)
          }}
        />
      )}
      {menu && (
        <RailMenu
          state={menu}
          accountId={a.info.id}
          serverUrl={a.info.serverUrl}
          style="bar"
          split={split}
          moves={moves}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}

export function ServerRail() {
  const { t } = useTranslation()
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  // The badges count unread threads too, which change with what's loaded and read
  useApp((s) => s.chats)
  useThreadPrefs((s) => s.seen)
  const activeId = useApp((s) => s.activeAccountId)
  // A Microsoft account's hub, shown with its server's views
  const hub = useMicrosoft((s) => s.hub)
  const simpleChosen = usePrefs((s) => s.railSimple)
  const labels = usePrefs((s) => s.railLabels)
  const large = usePrefs((s) => s.railLarge)
  const [dragId, setDragId] = useState<string | null>(null)
  const [serverMenu, setServerMenu] = useState<{ anchor: Anchor; id: string } | null>(null)
  // Only with one server: with more, the servers are how to switch between them
  const simple = simpleChosen && order.length === 1
  const active = activeId ? accounts[activeId] : undefined

  const onDrop = (targetId: string): void => {
    if (!dragId || dragId === targetId) return
    const ids = order.filter((id) => id !== dragId)
    ids.splice(ids.indexOf(targetId), 0, dragId)
    void reorderAccounts(ids)
  }
  /** Moves a server one place up or down, keeping the focus on it */
  const moveServer = (id: string, d: -1 | 1): void => {
    const i = order.indexOf(id)
    if (i < 0 || i + d < 0 || i + d >= order.length) return
    const ids = order.filter((x) => x !== id)
    ids.splice(i + d, 0, id)
    void reorderAccounts(ids)
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`.server-btn[data-account="${CSS.escape(id)}"]`)?.focus()
      announce(t(d < 0 ? 'a11y.movedUp' : 'a11y.movedDown'))
    })
  }

  return (
    <nav
      className={`server-rail${labels ? ' wide' : ''}${large ? ' large' : ''}${simple ? ' simple' : ''}`}
      aria-label={t('rail.servers')}
    >
      {active && (
        // Anything of the server's chosen leaves a Microsoft account's hub
        <div
          className="rail-top"
          onClickCapture={(e) => {
            if (hub && !(e.target as Element).closest('[data-mode^="ms:"]'))
              useMicrosoft.setState({ hub: null })
          }}
        >
          <Apps a={active} simple={simple} />
        </div>
      )}
      {/* The call, when its controls go on the left bar (Settings → Chat and calls → During a call) */}
      <RailCall />
      <div className="rail-servers">
        {!simple &&
          order.map((id, i) => {
            const a = accounts[id]
            if (!a) return null
            const on = id === activeId && !hub
            const title = `${a.info.label} — ${a.info.serverUrl.replace(/^https?:\/\//, '')}${i < 9 ? ` (${shortcut}${i + 1})` : ''}`
            return (
              <button
                key={id}
                className={`server-btn${on ? ' active' : ''}${dragId === id ? ' dragging' : ''}`}
                style={{ background: a.info.color }}
                title={title}
                aria-label={title}
                aria-current={on ? 'true' : undefined}
                data-account={id}
                aria-haspopup="menu"
                onClick={() => {
                  if (hub) useMicrosoft.setState({ hub: null })
                  selectAccount(id)
                }}
                onKeyDown={(e) => {
                  const d = moveKey(e)
                  if (!d) return
                  e.preventDefault()
                  e.stopPropagation()
                  moveServer(id, d)
                }}
                draggable
                onDragStart={() => setDragId(id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(e) => dragId && e.preventDefault()}
                onDrop={() => onDrop(id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setServerMenu({ anchor: { x: e.clientX, y: e.clientY }, id })
                }}
              >
                {initials(a.info.label)}
                <ServerBadges a={a} />
              </button>
            )
          })}
        <MicrosoftRail />
        {!simple && (
          <button
            className="server-add"
            title={t('app.welcome.addServer')}
            aria-label={t('app.welcome.addServer')}
            onClick={() => setApp({ modal: { type: 'add-server' } })}
          >
            <Plus size={18} />
          </button>
        )}
      </div>
      {serverMenu && (
        <Menu anchor={serverMenu.anchor} onClose={() => setServerMenu(null)}>
          <MenuItem
            icon={<Settings size={18} />}
            label={t('header.serverSettings')}
            onClick={() => {
              setServerMenu(null)
              setApp({ modal: { type: 'server-settings', accountId: serverMenu.id } })
            }}
          />
          {order.length > 1 && <MenuSeparator />}
          {order.indexOf(serverMenu.id) > 0 && (
            <MenuItem
              icon={<ArrowUp size={18} />}
              label={t('sidebar.moveUp')}
              onClick={() => {
                setServerMenu(null)
                moveServer(serverMenu.id, -1)
              }}
            />
          )}
          {order.indexOf(serverMenu.id) < order.length - 1 && (
            <MenuItem
              icon={<ArrowDown size={18} />}
              label={t('sidebar.moveDown')}
              onClick={() => {
                setServerMenu(null)
                moveServer(serverMenu.id, 1)
              }}
            />
          )}
        </Menu>
      )}
    </nav>
  )
}
