import { useEffect, useRef, useState } from 'react'
import {
  Clock,
  ExternalLink,
  FolderPlus,
  Home,
  PanelLeft,
  Plus,
  Presentation,
  Share2,
  Star,
  Upload,
  Users
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { useFiles, type FilesPlace } from '@renderer/store/files'
import { newFolder, openPlace, uploadFiles } from '@renderer/sync/file-browser'
import { useFeature } from '@renderer/sync/features'
import { newWhiteboard } from '@renderer/sync/whiteboard'
import { CallWidget } from '../calls/CallWidget'
import { anchorFrom, Menu, MenuItem, useMenuState, type Anchor } from '../common/Menu'
import { addShortcut } from '@renderer/sync/shortcuts'
import type { ShortcutTarget } from '@renderer/lib/rail'
import { PartSettingsButton } from '../common/PartSettings'

// Files' sidebar: New (a folder, files from the computer, a whiteboard), and where to look: all your
// files, recent ones, favorites, what's shared with you and by you, and your whiteboards.

const PLACES = [
  { kind: 'recent', labelKey: 'place.recent', icon: <Clock size={16} /> },
  { kind: 'favorites', labelKey: 'place.favorites', icon: <Star size={16} /> },
  { kind: 'shared-with-you', labelKey: 'place.sharedWithYou', icon: <Users size={16} /> },
  { kind: 'shared-by-you', labelKey: 'place.sharedByYou', icon: <Share2 size={16} /> },
  { kind: 'whiteboards', labelKey: 'place.whiteboards', icon: <Presentation size={16} /> }
] as const satisfies {
  kind: Exclude<FilesPlace['kind'], 'search' | 'folder'>
  labelKey: string
  icon: React.ReactNode
}[]

export function FilesSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['files', 'common'])
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const place = useFiles((s) => s.accounts[accountId]?.place)
  const loaded = useFiles((s) => !!s.accounts[accountId])
  const whiteboard = useFeature(accountId, 'whiteboard')
  const menu = useMenuState()
  // Right-clicking one of the places: to put it in the left bar
  const [pinMenu, setPinMenu] = useState<{ anchor: Anchor; target: ShortcutTarget; name: string } | null>(
    null
  )
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!loaded) openPlace(accountId, { kind: 'folder', path: '/' })
  }, [accountId, loaded])

  const kind = place?.kind ?? 'folder'
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-header-title static">{label}</span>
        <PartSettingsButton part="files" />
      </div>
      <div className="sidebar-scroll cal-side ws-side">
        <button className="cal-new" onClick={(e) => menu.open(anchorFrom(e.currentTarget), true)}>
          <Plus size={16} /> {t('sidebar.new')}
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            void uploadFiles(accountId, files)
          }}
        />
        <div className="cal-section">
          <div className="cal-section-title">{t('common:apps.files')}</div>
          <button
            className={`cal-item${kind === 'folder' ? ' active' : ''}`}
            onClick={() => openPlace(accountId, { kind: 'folder', path: '/' })}
            onContextMenu={(e) => {
              e.preventDefault()
              setPinMenu({
                anchor: { x: e.clientX, y: e.clientY },
                target: { kind: 'folder', path: '/' },
                name: t('place.allFiles')
              })
            }}
          >
            <Home size={16} />
            <span className="cal-item-name">{t('place.allFiles')}</span>
          </button>
          {PLACES.filter((p) => p.kind !== 'whiteboards' || whiteboard).map((p) => (
            <button
              key={p.kind}
              className={`cal-item${kind === p.kind ? ' active' : ''}`}
              onClick={() => openPlace(accountId, { kind: p.kind })}
              onContextMenu={(e) => {
                e.preventDefault()
                setPinMenu({
                  anchor: { x: e.clientX, y: e.clientY },
                  target: { kind: 'files-list', list: p.kind },
                  name: t(p.labelKey)
                })
              }}
            >
              {p.icon}
              <span className="cal-item-name">{t(p.labelKey)}</span>
            </button>
          ))}
        </div>
        <button
          className="cal-side-link"
          onClick={() =>
            void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/files/`)
          }
        >
          <ExternalLink size={13} /> {t('sidebar.openInNextcloud')}
        </button>
      </div>
      <CallWidget />

      {pinMenu && (
        <Menu anchor={pinMenu.anchor} onClose={() => setPinMenu(null)}>
          <MenuItem
            icon={<PanelLeft size={18} />}
            label={t('menu.addToLeftBar')}
            onClick={() => {
              setPinMenu(null)
              addShortcut(accountId, pinMenu.target, pinMenu.name)
            }}
          />
        </Menu>
      )}

      {menu.state && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          <MenuItem
            icon={<FolderPlus size={18} />}
            label={t('sidebar.newFolder')}
            onClick={() => {
              menu.close()
              newFolder(accountId)
            }}
          />
          <MenuItem
            icon={<Upload size={18} />}
            label={t('sidebar.upload')}
            onClick={() => {
              menu.close()
              picker.current?.click()
            }}
          />
          {whiteboard && (
            <MenuItem
              icon={<Presentation size={18} />}
              label={t('sidebar.newWhiteboard')}
              onClick={() => {
                menu.close()
                newWhiteboard(accountId)
              }}
            />
          )}
        </Menu>
      )}
    </aside>
  )
}
