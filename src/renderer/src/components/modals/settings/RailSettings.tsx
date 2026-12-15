import { Fragment, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar, Ellipsis, FolderOpen, GripVertical, Mail, MessagesSquare, Phone } from 'lucide-react'
import {
  barSplit,
  dockRoom,
  dockSplit,
  DOCK_INSET,
  keptUnderMore,
  placeMore,
  underMore,
  type RailStyle
} from '@renderer/lib/rail'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../../common/Modal'
import { moveKey, useRailMoves } from '../../sidebar/RailParts'
import { useServerItems } from '../../sidebar/rail-items'
import { useShownSidebarWidth } from '../../sidebar/SidebarResizer'
import { Row } from './ui'

// Settings → Appearance → Left bar and list: the left bar's style (the bar with names at the far left, or a
// dock under the sidebar, each with a small picture), the bar's own choices, and what shows directly: on the
// bar each app and shortcut is on it or under More; in the dock the order decides, the first that fit at the
// sidebar's width being in it (a line shows where it ends). Both lists are dragged (or Alt+↑ ↓) into order.

/** The little pictures of the two styles */
function StylePreview({ style }: { style: RailStyle }) {
  const icons = [MessagesSquare, Mail, Calendar, Phone, FolderOpen]
  return (
    <span className={`rail-style-preview ${style}`} aria-hidden="true">
      {style === 'bar' && (
        <span className="rsp-bar">
          {icons.slice(0, 4).map((Icon, n) => (
            <span key={n} className={`rsp-app${n === 0 ? ' on' : ''}`}>
              <Icon size={9} />
              <i />
            </span>
          ))}
        </span>
      )}
      <span className="rsp-side">
        {style === 'dock' && (
          <span className="rsp-switcher">
            <b />
            <i />
          </span>
        )}
        <i />
        <i />
        <i className="long" />
        <i />
        {style === 'dock' && (
          <span className="rsp-dock">
            {[...icons, Ellipsis].map((Icon, n) => (
              <span key={n} className={n === 0 ? 'on' : undefined}>
                <Icon size={8} />
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="rsp-center" />
    </span>
  )
}

export function RailSettings() {
  const { t } = useTranslation('settings')
  const style = usePrefs((s) => s.railStyle)
  const labels = usePrefs((s) => s.railLabels)
  const large = usePrefs((s) => s.railLarge)
  const simple = usePrefs((s) => s.railSimple)
  const set = usePrefs((s) => s.set)
  const serverCount = useApp((s) => s.accountOrder.length)
  return (
    <>
      <div className="setting-row rail-style-row">
        <div className="sr-label">
          <div className="sr-title" id="rail-style-title">
            {t('appearance.railStyle.title')}
          </div>
          <div className="rail-style-cards" role="radiogroup" aria-labelledby="rail-style-title">
            {(['bar', 'dock'] as const).map((s) => (
              <button
                key={s}
                role="radio"
                aria-checked={style === s}
                className={`rail-style-card${style === s ? ' selected' : ''}`}
                onClick={() => set({ railStyle: s })}
              >
                <StylePreview style={s} />
                <span className="rail-style-name">{t(`appearance.railStyle.${s}`)}</span>
                <span className="rail-style-sub">{t(`appearance.railStyle.${s}Sub`)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {/* Only for the bar: the dock has neither names nor a server button */}
      {style === 'bar' && (
        <>
          <Row title={t('appearance.railLabels.title')} sub={t('appearance.railLabels.sub')}>
            <Toggle on={labels} onChange={(v) => set({ railLabels: v })} />
          </Row>
          <Row title={t('appearance.railLarge.title')} sub={t('appearance.railLarge.sub')}>
            <Toggle on={large} onChange={(v) => set({ railLarge: v })} />
          </Row>
          <Row
            title={t('appearance.railSimple.title')}
            sub={serverCount === 1 ? t('appearance.railSimple.subOne') : t('appearance.railSimple.subMany')}
          >
            <Toggle
              on={simple && serverCount === 1}
              disabled={serverCount !== 1}
              onChange={(v) => set({ railSimple: v })}
            />
          </Row>
        </>
      )}
      <RailList style={style} />
    </>
  )
}

/** What's on the bar (or in the dock), for the server shown: its apps and shortcuts in order */
function RailList({ style }: { style: RailStyle }) {
  const { t } = useTranslation('settings')
  const a = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId] : undefined))
  const items = useServerItems(a)
  const railMore = usePrefs((s) => s.railMore)
  const placed = usePrefs((s) => s.railPlaced)
  // The dock's room at the width the sidebar shows at now
  const width = useShownSidebarWidth()
  const root = useRef<HTMLDivElement | null>(null)
  const shown = items.map((i) => i.id)
  // Moved among all of them: More is a list of its own only on the bar itself
  const moves = useRailMoves(a?.info.id ?? '', 'dock', { shown, on: shown, more: [] }, () => root.current)
  if (!a || !items.length) return null
  const { more } = barSplit(shown, underMore(railMore, placed))
  const room = dockRoom(width - DOCK_INSET)
  const { dock } = dockSplit(shown, room, keptUnderMore(placed))
  const bar = style === 'bar'
  return (
    <div className="setting-row rail-list-row">
      <div className="sr-label">
        <div className="sr-title">
          {bar ? t('appearance.railList.barTitle') : t('appearance.railList.dockTitle')}
        </div>
        <div className="sr-sub">
          {bar ? t('appearance.railList.barSub') : t('appearance.railList.dockSub')}
        </div>
        <div
          className={`rail-list${moves.dragging ? ' dragging' : ''}`}
          role="list"
          aria-label={bar ? t('appearance.railList.barTitle') : t('appearance.railList.dockTitle')}
          ref={root}
        >
          {items.map((i, n) => {
            const under = bar ? more.includes(i.id) : !dock.includes(i.id)
            const drag = moves.drag(i.id)
            const name = i.shortcut ? t('appearance.railList.shortcut', { name: i.title }) : i.title
            return (
              <Fragment key={i.id}>
                {!bar && n === dock.length && (
                  <div className="rail-list-line" role="separator">
                    <span>{t('appearance.railList.room', { count: dock.length })}</span>
                  </div>
                )}
                <div
                  role="listitem"
                  className={`rail-list-item${under ? ' under' : ''}${drag.over === i.id ? ' drop-target' : ''}`}
                  draggable
                  onDragStart={(e) => drag.onDragStart(e, i.id)}
                  onDragOver={(e) => drag.onDragOver(e, i.id)}
                  onDrop={(e) => drag.onDrop(e, i.id)}
                  onDragEnd={drag.onDragEnd}
                >
                  <button
                    className="rail-list-grip"
                    data-mode={i.id}
                    title={t('appearance.railList.move')}
                    aria-label={t('appearance.railList.moveName', { name })}
                    onKeyDown={(e) => {
                      const d = moveKey(e)
                      if (!d) return
                      e.preventDefault()
                      moves.move(i.id, d)
                    }}
                  >
                    <GripVertical size={14} />
                  </button>
                  <span className="rail-list-icon">{i.icon(16)}</span>
                  <span className="rail-list-name">{name}</span>
                  <span className="rail-list-where">
                    {bar
                      ? under
                        ? t('appearance.railList.underMore')
                        : t('appearance.railList.onBar')
                      : under
                        ? t('appearance.railList.underMore')
                        : t('appearance.railList.inDock')}
                  </span>
                  {bar && (
                    <Toggle
                      on={!under}
                      label={t('appearance.railList.onBarName', { name })}
                      onChange={(v) => usePrefs.getState().set(placeMore(railMore, placed, i.id, !v))}
                    />
                  )}
                </div>
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}
