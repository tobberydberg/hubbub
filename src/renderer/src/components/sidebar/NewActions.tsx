import type { ReactNode } from 'react'
import {
  ChevronDown,
  Compass,
  FolderPlus,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Presentation,
  Upload,
  UserPlus
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { newSection, noSidebar } from '@renderer/lib/sidebar'
import { setApp, useApp } from '@renderer/store/app'
import { useAssistant } from '@renderer/store/assistant'
import { updateContacts, useContacts } from '@renderer/store/contacts'
import { openPage } from '@renderer/sync/assistant'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { writableBooks } from '@renderer/sync/contact-book'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import { newFolder, uploadFiles } from '@renderer/sync/file-browser'
import { newMessage } from '@renderer/sync/mail'
import { useMsShown } from '@renderer/sync/microsoft'
import { newNote } from '@renderer/sync/notes'
import { newWhiteboard } from '@renderer/sync/whiteboard'
import { anchorFrom, Menu, MenuItem, MenuSeparator, useMenuState, type Anchor } from '../common/Menu'
import { askNewBoard } from '../deck/DeckSidebar'
import { useSidebarHidden } from './SidebarToggle'

// What the New button at the top of each part's sidebar does, in one place: the sidebars use it, and so
// does the top bar, which shows the part's New button next to the sidebar button while the sidebar is
// hidden (NewInTopBar).

/** Calendar: a new event */
export function newEvent(accountId: string): void {
  setApp({ modal: { type: 'event-edit', accountId } })
}

/** Tasks: a new task, which the task list starts */
export function newTask(): void {
  window.dispatchEvent(new Event('hubbub:new-task'))
}

/** Contacts: a new contact, in a book you may write to (see writableBooks) */
export function newContact(accountId: string): void {
  updateContacts(accountId, (c) => {
    c.editing = 'new'
    c.newDraft = undefined
    c.open = null
    if (c.filter.kind === 'suggested') c.filter = { kind: 'all' }
  })
}

/** The Assistant: a new chat with the AI */
export function newAssistantChat(accountId: string): void {
  openPage(accountId, { kind: 'chat', sessionId: null })
}

/** Files: picks files on the computer and uploads them to the folder shown */
export function uploadFromComputer(accountId: string): void {
  const picker = document.createElement('input')
  picker.type = 'file'
  picker.multiple = true
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])]
    if (files.length) void uploadFiles(accountId, files)
  })
  picker.click()
}

interface MenuProps {
  accountId: string
  anchor: Anchor
  onClose: () => void
}

/** Files' New menu: a folder, files from the computer, a whiteboard (when the server has whiteboards) */
export function FilesNewMenu({ accountId, anchor, onClose }: MenuProps) {
  const { t } = useTranslation('files')
  const whiteboard = useFeature(accountId, 'whiteboard')
  const pick = (run: () => void) => () => {
    onClose()
    run()
  }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={<FolderPlus size={18} />}
        label={t('sidebar.newFolder')}
        onClick={pick(() => newFolder(accountId))}
      />
      <MenuItem
        icon={<Upload size={18} />}
        label={t('sidebar.upload')}
        onClick={pick(() => uploadFromComputer(accountId))}
      />
      {whiteboard && (
        <MenuItem
          icon={<Presentation size={18} />}
          label={t('sidebar.newWhiteboard')}
          onClick={pick(() => newWhiteboard(accountId))}
        />
      )}
    </Menu>
  )
}

/** The chat's + menu: a new channel, a direct message, a call, browsing channels, a new category */
export function ChatAddMenu({ accountId, anchor, onClose }: MenuProps) {
  const { t } = useTranslation()
  const pick = (run: () => void) => () => {
    onClose()
    run()
  }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        icon={<MessageSquarePlus size={18} />}
        label={t('sidebar.createChannel')}
        onClick={pick(() => setApp({ modal: { type: 'new-conversation', kind: 'channel' } }))}
      />
      <MenuItem
        icon={<UserPlus size={18} />}
        label={t('sidebar.openDm')}
        onClick={pick(() => setApp({ modal: { type: 'new-conversation', kind: 'dm' } }))}
      />
      <MenuItem
        icon={<Phone size={18} />}
        label={t('sidebar.startCall')}
        onClick={pick(() => setApp({ modal: { type: 'new-conversation', kind: 'call' } }))}
      />
      <MenuItem
        icon={<Compass size={18} />}
        label={t('sidebar.browseChannels')}
        onClick={pick(() => setApp({ modal: { type: 'browse' } }))}
      />
      <MenuSeparator />
      <MenuItem
        icon={<FolderPlus size={18} />}
        label={t('sidebar.createCategory')}
        onClick={pick(() => setApp({ modal: { type: 'category-name', accountId } }))}
      />
    </Menu>
  )
}

/** In the top bar while the part's sidebar is hidden: the sidebar's New button */
export function NewInTopBar() {
  const accountId = useApp((s) => s.activeAccountId)
  const section = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a && !noSidebar(a.view) ? newSection(a.view) : null
  })
  const hidden = useSidebarHidden()
  if (!hidden || !accountId || !section) return null
  switch (section) {
    case 'mail':
      return <MailNew accountId={accountId} />
    case 'calendar':
      return <CalendarNew accountId={accountId} />
    case 'tasks':
      return <TasksNew />
    case 'notes':
      return <NotesNew accountId={accountId} />
    case 'deck':
      return <DeckNew accountId={accountId} />
    case 'contacts':
      return <ContactsNew accountId={accountId} />
    case 'files':
      return <FilesNew accountId={accountId} />
    case 'assistant':
      return <AssistantNew accountId={accountId} />
    case 'chat':
      return <ChatNew accountId={accountId} />
  }
}

/** The compact blue button; only its icon in a narrow window */
function TopNewButton(props: {
  icon: ReactNode
  label: string
  title?: string
  menu?: boolean
  disabled?: boolean
  onClick: (el: HTMLElement) => void
}) {
  return (
    <button
      className="gh-new"
      title={props.title ?? props.label}
      aria-label={props.label}
      aria-haspopup={props.menu ? 'menu' : undefined}
      disabled={props.disabled}
      onClick={(e) => props.onClick(e.currentTarget)}
    >
      {props.icon}
      <span className="gh-new-label">{props.label}</span>
      {props.menu && <ChevronDown size={14} className="gh-new-more" />}
    </button>
  )
}

function MailNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  return (
    <TopNewButton
      icon={<Pencil size={15} />}
      label={t('sidebar.newMessage')}
      onClick={() => void newMessage(accountId)}
    />
  )
}

function CalendarNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('calendar')
  const changes = mayChange(useCalendarAccess(accountId))
  if (!changes) return null
  return (
    <TopNewButton
      icon={<Plus size={15} />}
      label={t('sidebar.newEvent')}
      onClick={() => newEvent(accountId)}
    />
  )
}

function TasksNew() {
  const { t } = useTranslation('tasks')
  return <TopNewButton icon={<Plus size={15} />} label={t('sidebar.newTask')} onClick={newTask} />
}

function NotesNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('notes')
  return (
    <TopNewButton
      icon={<Plus size={15} />}
      label={t('sidebar.newNote')}
      onClick={() => void newNote(accountId)}
    />
  )
}

function DeckNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('deck')
  return (
    <TopNewButton
      icon={<Plus size={15} />}
      label={t('deck.sidebar.newBoard')}
      onClick={() => askNewBoard(accountId)}
    />
  )
}

function ContactsNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('contacts')
  // writableBooks reads these
  useContacts((s) => s.accounts[accountId]?.books)
  useMsShown(accountId, 'contacts')
  return (
    <TopNewButton
      icon={<Plus size={15} />}
      label={t('sidebar.newContact')}
      disabled={!writableBooks(accountId).length}
      onClick={() => newContact(accountId)}
    />
  )
}

function FilesNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('files')
  const menu = useMenuState()
  return (
    <>
      <TopNewButton
        icon={<Plus size={15} />}
        label={t('sidebar.new')}
        menu
        onClick={(el) => menu.open(anchorFrom(el), true)}
      />
      {menu.state && <FilesNewMenu accountId={accountId} anchor={menu.state.anchor} onClose={menu.close} />}
    </>
  )
}

function AssistantNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation('assistant')
  const chat = useAssistant((s) => {
    const a = s.accounts[accountId]?.assistant
    return a !== null && a !== undefined
  })
  if (!chat) return null
  return (
    <TopNewButton
      icon={<Plus size={15} />}
      label={t('chat.new')}
      onClick={() => newAssistantChat(accountId)}
    />
  )
}

function ChatNew({ accountId }: { accountId: string }) {
  const { t } = useTranslation()
  const talk = useHasTalk(accountId)
  const menu = useMenuState()
  if (!talk) return null
  return (
    <>
      <TopNewButton
        icon={<Plus size={15} />}
        label={t('sidebar.new')}
        title={t('sidebar.addChannels')}
        menu
        onClick={(el) => menu.open(anchorFrom(el), true)}
      />
      {menu.state && <ChatAddMenu accountId={accountId} anchor={menu.state.anchor} onClose={menu.close} />}
    </>
  )
}
