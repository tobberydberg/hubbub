import { useEffect, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  Folder,
  FolderPlus,
  Inbox,
  MailCheck,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Tag,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailFolder, MailFolderRole } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { childPath, folderRows, labelName, renamedPath, roleName } from '@renderer/lib/mail-folders'
import { unifiedFolders, unifiedRoles } from '@renderer/lib/mail-unified'
import { setApp, useApp } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import {
  deleteFolder,
  emptyFolder,
  loadMail,
  markFolderRead,
  moveMessages,
  newFolder,
  newMessage,
  openPlace,
  renameFolder,
  searchMail,
  selectedMessages
} from '@renderer/sync/mail'
import { addShortcut } from '@renderer/sync/shortcuts'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { CallWidget } from '../calls/CallWidget'
import { OutboxFolder } from './Outbox'
import { Menu, MenuItem, MenuSeparator, useMenuState } from '../common/Menu'
import { PartSettingsButton } from '../common/PartSettings'

// Mail's sidebar: a new message, each mail account's folders (special ones first, with how many are
// unread), messages waiting to be sent, labels and saved searches. Messages dragged onto a folder move
// there; right-click a folder for what can be done with it.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

export const MAIL_DRAG = 'application/x-hubbub-mail'

const ROLE_ICONS: Record<string, ReactNode> = {
  inbox: <Inbox size={16} />,
  sent: <Send size={16} />,
  drafts: <FileText size={16} />,
  trash: <Trash2 size={16} />,
  junk: <ShieldAlert size={16} />,
  archive: <Archive size={16} />,
  snoozed: <Clock size={16} />
}

export function MailSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const serverLabel = useApp((s) => s.accounts[accountId]?.info.label)
  // In a Microsoft account's hub: its name, and none of the server's mail settings
  const hub = useMicrosoft((s) => s.accounts.find((a) => a.id === s.hub && a.serverId === accountId))
  const label = hub?.name ?? serverLabel
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const state = useMail((s) => s.accounts[accountId])
  const savedSearches = usePrefs((s) => s.mailSavedSearches[accountId] ?? NONE)
  const imapLabels = usePrefs((s) => s.mailLabels[accountId] ?? NONE)
  const unifiedStored = usePrefs((s) => s.mailUnified[accountId])
  const folded = usePrefs((s) => s.mailCollapsedAccounts[accountId] ?? NONE)
  const [over, setOver] = useState<string | null>(null)
  const menu = useMenuState<{ folder: MailFolder; name: string; hasChildren: boolean }>()
  const searchMenu = useMenuState<string>()

  useEffect(() => {
    if (!state || state.backend !== sourceOf(accountId)) void loadMail(accountId)
  }, [accountId, state])

  const accounts = state?.accounts ?? []
  const place = state?.place
  const many = accounts.length > 1
  // All accounts: the folders chosen that at least one account has
  const unified = many
    ? unifiedRoles(unifiedStored).filter((r) => unifiedFolders(accounts, state?.folders ?? {}, r).length)
    : []
  /** Unread in a role's folder of every account (none counted in Sent and Trash) */
  const unifiedUnread = (role: MailFolderRole): number =>
    role === 'sent' || role === 'trash'
      ? 0
      : unifiedFolders(accounts, state?.folders ?? {}, role).reduce((n, f) => n + f.unread, 0)
  /** Folds an account (or All accounts) away in the sidebar, or shows it again; kept */
  const toggleAccount = (id: string): void => {
    const prefs = usePrefs.getState()
    const now = prefs.mailCollapsedAccounts[accountId] ?? []
    prefs.set({
      mailCollapsedAccounts: {
        ...prefs.mailCollapsedAccounts,
        [accountId]: now.includes(id) ? now.filter((x) => x !== id) : [...now, id]
      }
    })
  }
  const labels =
    state?.backend === 'imap'
      ? imapLabels
      : [...new Set([...ncTagNames.keys(), ...(state?.list?.messages ?? []).flatMap((m) => m.labels)])]

  const toggleCollapsed = (key: string): void => {
    useMail.setState((s) => {
      const m = s.accounts[accountId]
      if (!m) return
      m.collapsed = m.collapsed.includes(key) ? m.collapsed.filter((k) => k !== key) : [...m.collapsed, key]
    })
  }

  const onDrop = (e: DragEvent, folder: MailFolder): void => {
    e.preventDefault()
    setOver(null)
    if (!e.dataTransfer.types.includes(MAIL_DRAG)) return
    const ms = selectedMessages(accountId)
    if (ms.length) void moveMessages(accountId, ms, folder)
  }

  const openMenu = (e: MouseEvent, folder: MailFolder, name: string, hasChildren: boolean): void => {
    e.preventDefault()
    menu.open({ x: e.clientX, y: e.clientY }, { folder, name, hasChildren })
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-header-title static">{label}</span>
        <PartSettingsButton part="mail" />
      </div>
      <div className="sidebar-scroll cal-side ws-side mail-side">
        <button className="cal-new" onClick={() => void newMessage(accountId)}>
          <Pencil size={16} /> {t('sidebar.newMessage')}
        </button>
        {!state?.accounts && !state?.error && (
          <div className="mail-side-loading">
            <div className="spinner" />
          </div>
        )}
        {unified.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title mail-account-title">
              <AccountToggle
                name={t('unified.title')}
                folded={folded.includes(UNIFIED)}
                unread={unified.includes('inbox') ? unifiedUnread('inbox') : 0}
                onToggle={() => toggleAccount(UNIFIED)}
              />
            </div>
            {!folded.includes(UNIFIED) &&
              unified.map((role) => {
                const unread = unifiedUnread(role)
                return (
                  <button
                    key={role}
                    className={`cal-item mail-folder${place?.kind === 'unified' && place.role === role ? ' active' : ''}`}
                    style={{ paddingLeft: 6 }}
                    onClick={() => void openPlace(accountId, { kind: 'unified', role })}
                  >
                    <span className="mail-folder-toggle" />
                    {ROLE_ICONS[role]}
                    <span className="cal-item-name">{roleName(role)}</span>
                    {unread > 0 && (
                      <span className={`mail-unread${role === 'inbox' ? ' strong' : ''}`}>{unread}</span>
                    )}
                  </button>
                )
              })}
          </div>
        )}
        {accounts.map((a) => {
          const rows = folderRows(state?.folders[a.id] ?? [])
          const hidden = new Set<string>()
          const accountFolded = folded.includes(a.id)
          return (
            <div key={a.id} className="cal-section">
              <div className="cal-section-title mail-account-title" title={a.email}>
                <AccountToggle
                  name={many ? a.email : t('sidebar.folders')}
                  folded={accountFolded}
                  unread={state?.folders[a.id]?.find((f) => f.role === 'inbox')?.unread ?? 0}
                  onToggle={() => toggleAccount(a.id)}
                />
                <button
                  className="mail-side-add"
                  title={t('sidebar.newFolder')}
                  onClick={() =>
                    newFolder(accountId, a.id, (n) => childPath(n, null, state?.folders[a.id] ?? []))
                  }
                >
                  <FolderPlus size={14} />
                </button>
              </div>
              {(accountFolded ? [] : rows).map((r) => {
                const key = `${a.id}::${r.folder.path}`
                // Under a collapsed folder: hidden
                const parentKey = [...hidden].find((h) => key.startsWith(`${h}${r.folder.delimiter}`))
                if (parentKey) {
                  if (r.parent) hidden.add(key)
                  return null
                }
                // Each shared mailbox (under "Shared") starts closed, as it's often someone's whole mailbox
                const closedFirst = !!r.folder.shared && r.depth === 1 && r.parent
                const collapsed = closedFirst !== (state?.collapsed.includes(key) ?? false)
                if (collapsed) hidden.add(key)
                const active =
                  place?.kind === 'folder' && place.account === a.id && place.folder === r.folder.id
                return (
                  <button
                    key={r.folder.id}
                    className={`cal-item mail-folder${active ? ' active' : ''}${over === key ? ' drop-target' : ''}${r.folder.selectable ? '' : ' unselectable'}`}
                    style={{ paddingLeft: 6 + r.depth * 14 }}
                    onClick={() => {
                      if (r.folder.selectable)
                        void openPlace(accountId, { kind: 'folder', account: a.id, folder: r.folder.id })
                      else if (r.parent) toggleCollapsed(key)
                    }}
                    onContextMenu={(e) =>
                      r.placeholder ? e.preventDefault() : openMenu(e, r.folder, r.name, r.parent)
                    }
                    onDragOver={(e) => {
                      if (!r.folder.selectable || !e.dataTransfer.types.includes(MAIL_DRAG)) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      setOver(key)
                    }}
                    onDragLeave={() => setOver((o) => (o === key ? null : o))}
                    onDrop={(e) => onDrop(e, r.folder)}
                  >
                    {r.parent ? (
                      <span
                        className="mail-folder-toggle"
                        role="button"
                        title={collapsed ? t('sidebar.showSubfolders') : t('sidebar.hideSubfolders')}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleCollapsed(key)
                        }}
                      >
                        {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                      </span>
                    ) : (
                      <span className="mail-folder-toggle" />
                    )}
                    {(r.folder.role && ROLE_ICONS[r.folder.role]) ||
                      (r.folder.shared && r.depth === 0 ? <Users size={16} /> : <Folder size={16} />)}
                    <span className="cal-item-name">{r.name}</span>
                    {(() => {
                      // A closed folder counts what's unread in its subfolders too
                      const unread =
                        (r.folder.role === 'sent' || r.folder.role === 'trash' ? 0 : r.folder.unread) +
                        (collapsed ? r.unreadBelow : 0)
                      return (
                        unread > 0 && (
                          <span className={`mail-unread${r.folder.role === 'inbox' ? ' strong' : ''}`}>
                            {unread}
                          </span>
                        )
                      )
                    })()}
                  </button>
                )
              })}
            </div>
          )
        })}
        {accounts.length > 0 && !hub && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.more')}</div>
            <OutboxFolder accountId={accountId} place={place} />
            <button
              className={`cal-item${place?.kind === 'scheduled' ? ' active' : ''}`}
              onClick={() => void openPlace(accountId, { kind: 'scheduled' })}
            >
              <MailCheck size={16} />
              <span className="cal-item-name">{t('sidebar.scheduled')}</span>
            </button>
          </div>
        )}
        {accounts.length > 0 && labels.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.labels')}</div>
            {labels.map((l) => {
              const q = `label:${l}`
              return (
                <button
                  key={l}
                  className={`cal-item${state?.query === q ? ' active' : ''}`}
                  title={t('sidebar.labelTitle')}
                  onClick={() => void searchMail(accountId, state?.query === q ? '' : q)}
                >
                  <Tag size={16} />
                  <span className="cal-item-name">{ncTagNames.get(l) ?? labelName(l)}</span>
                </button>
              )
            })}
          </div>
        )}
        {savedSearches.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.savedSearches')}</div>
            {savedSearches.map((s) => (
              <button
                key={s.id}
                className={`cal-item${state?.query === s.query ? ' active' : ''}`}
                title={s.query}
                onClick={() => void searchMail(accountId, s.query)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  searchMenu.open({ x: e.clientX, y: e.clientY }, s.id)
                }}
              >
                <Search size={16} />
                <span className="cal-item-name">{s.name}</span>
              </button>
            ))}
          </div>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        {!hub && (
          <button
            className="cal-side-link"
            onClick={() => setApp({ modal: { type: 'settings', tab: 'mail', section: 'rules' } })}
          >
            <Filter size={13} /> {t('sidebar.settings')}
          </button>
        )}
        {state?.backend === 'nextcloud' && !hub && (
          <button
            className="cal-side-link"
            onClick={() =>
              void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/mail/`)
            }
          >
            <ExternalLink size={13} /> {t('sidebar.openNextcloudMail')}
          </button>
        )}
      </div>
      <CallWidget />
      {menu.state && (
        <FolderMenu
          accountId={accountId}
          anchor={menu.state.anchor}
          folder={menu.state.data.folder}
          name={menu.state.data.name}
          onClose={menu.close}
        />
      )}
      {searchMenu.state && (
        <Menu anchor={searchMenu.state.anchor} onClose={searchMenu.close}>
          <MenuItem
            icon={<X size={18} />}
            danger
            label={t('sidebar.removeSavedSearch')}
            onClick={() => {
              const id = searchMenu.state?.data
              searchMenu.close()
              const prefs = usePrefs.getState()
              prefs.set({
                mailSavedSearches: {
                  ...prefs.mailSavedSearches,
                  [accountId]: (prefs.mailSavedSearches[accountId] ?? []).filter((x) => x.id !== id)
                }
              })
            }}
          />
        </Menu>
      )}
    </aside>
  )
}

/** All accounts' group in the sidebar, by the key it's kept folded under */
const UNIFIED = 'unified'

/** An account's heading, which folds its folders away (showing its inbox's unread then) or shows them */
function AccountToggle({
  name,
  folded,
  unread,
  onToggle
}: {
  name: string
  folded: boolean
  unread: number
  onToggle: () => void
}) {
  const { t } = useTranslation('mail')
  return (
    <button
      className="mail-account-toggle"
      aria-expanded={!folded}
      title={folded ? t('sidebar.showAccount', { name }) : t('sidebar.hideAccount', { name })}
      onClick={onToggle}
    >
      {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
      <span className="mail-account-name">{name}</span>
      {folded && unread > 0 && <span className="mail-unread strong">{unread}</span>}
    </button>
  )
}

function FolderMenu({
  accountId,
  anchor,
  folder,
  name,
  onClose
}: {
  accountId: string
  anchor: { x: number; y: number }
  folder: MailFolder
  name: string
  onClose: () => void
}) {
  const { t } = useTranslation('mail')
  const folders = useMail((s) => s.accounts[accountId]?.folders[folder.account] ?? NONE)
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  // Not Inbox, Sent and the like, and not someone else's folder
  const own = !folder.role && !folder.shared
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {folder.selectable && (
        <MenuItem
          icon={<MailCheck size={18} />}
          label={t('sidebar.markAllRead')}
          disabled={!folder.unread}
          onClick={run(() => void markFolderRead(accountId, folder))}
        />
      )}
      {(folder.role === 'trash' || folder.role === 'junk') && (
        <MenuItem
          icon={<Trash2 size={18} />}
          danger
          label={t('sidebar.empty', { name })}
          onClick={run(() => emptyFolder(accountId, folder, name))}
        />
      )}
      {!folder.shared && (
        <MenuItem
          icon={<Plus size={18} />}
          label={t('sidebar.newFolderInside')}
          onClick={run(() =>
            newFolder(accountId, folder.account, (n) => childPath(n, folder, folders), name)
          )}
        />
      )}
      {own && (
        <MenuItem
          icon={<Pencil size={18} />}
          label={t('sidebar.rename')}
          onClick={run(() => renameFolder(accountId, folder, name, (n) => renamedPath(folder, n)))}
        />
      )}
      {folder.selectable && (
        <MenuItem
          icon={<PanelLeft size={18} />}
          label={t('sidebar.addToLeftBar')}
          onClick={run(() =>
            addShortcut(accountId, { kind: 'mailbox', account: folder.account, folder: folder.id }, name)
          )}
        />
      )}
      {own && (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            danger
            label={t('sidebar.deleteFolder')}
            onClick={run(() => deleteFolder(accountId, folder, name))}
          />
        </>
      )}
    </Menu>
  )
}
