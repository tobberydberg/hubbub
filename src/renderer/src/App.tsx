import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CloudOff, LayoutGrid, MessagesSquare, Plus, X } from 'lucide-react'
import { applyTheme } from '@renderer/lib/themes'
import { serverHasTalk } from '@renderer/lib/server-parts'
import { t } from '@renderer/i18n'
import { setApp, showToast, useActiveAccount, useApp } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { closeRhs, navigateRooms, selectAccount } from '@renderer/sync/actions'
import { ChannelView } from './components/channel/ChannelView'
import { ThreadsView } from './components/channel/ThreadsView'
import { ActivityView } from './components/activity/ActivityView'
import { FollowUpView } from './components/followup/FollowUpView'
import { TodayView } from './components/today/TodayView'
import { AddPeople } from './components/calls/AddPeople'
import { CallPopout } from './components/calls/CallPopout'
import { CallMini } from './components/calls/CallMini'
import { RemindersWindow } from './components/reminders/RemindersWindow'
import { ComposeWindows } from './components/mail/ComposeWindow'
import { MessageWindows } from './components/mail/MessageWindow'
import { CallView } from './components/calls/CallView'
import { IncomingCalls } from './components/calls/IncomingCalls'
import { IncomingCallWindow } from './components/calls/IncomingCallWindow'
import { PushToTalk } from './components/calls/PushToTalk'
import { ScreenPicker } from './components/calls/ScreenPicker'
import { GlobalHeader } from './components/GlobalHeader'
import { ModalHost } from './components/modals/Modals'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { Toast } from './components/common/Toast'
import { ProfileCardHost } from './components/common/ProfileCard'
import { Rhs } from './components/rhs/Rhs'
import { ServerRail } from './components/sidebar/ServerRail'
import { SideColumn, useDockStyle } from './components/sidebar/SidebarDock'
import { isCertificateError } from './components/common/Certificate'
import { OfflineBanner } from './components/common/Connection'
import { connectionProblem } from './lib/connection'
import { getSync } from './sync/engine'
import { anyHasTalk, hasTalk } from './sync/features'
import { reviewCertificate, Sidebar, signInAgain } from './components/sidebar/Sidebar'
import logoUrl from './assets/logo.svg'
import { CalendarSidebar } from './components/calendar/CalendarSidebar'
import { CalendarView } from './components/calendar/CalendarView'
import { MeetingHub } from './components/calendar/MeetingHub'
import { useCalendar } from './store/calendar'
import { AssistantSidebar } from './components/assistant/AssistantSidebar'
import { AssistantView } from './components/assistant/AssistantView'
import { SidebarResizer, useShownSidebarWidth } from './components/sidebar/SidebarResizer'
import { SidebarReveal, toggleSidebar, useSidebarHidden } from './components/sidebar/SidebarToggle'
import { WorkspaceSidebar, WorkspaceView, type WorkspaceKind } from './components/Workspace'
import { ActivitySidebar } from './components/activity/ActivitySidebar'
import { DraftsView, UnreadView } from './components/channel/ChatLists'
import { KeyboardShortcuts } from './components/keys/KeyboardShortcuts'
import { EditedCopiesHost } from './components/files/EditedCopies'

const isMac = window.hubbub.platform === 'darwin'
/** Views that are a page of the server, kept open (hidden) while the call fills the window */
const KEPT_OPEN: WorkspaceKind[] = ['whiteboard', 'office', 'page']

function useTheme(): void {
  const theme = usePrefs((s) => s.theme)
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])
}

function useShortcuts(): void {
  useEffect(() => {
    const off = window.hubbub.app.onMenuCommand((cmd) => {
      switch (cmd.type) {
        case 'open-settings':
          return setApp({ modal: { type: 'settings' } })
        case 'add-server':
          return setApp({ modal: { type: 'add-server' } })
        // Conversations to find only where there's Talk; on a server without, a new one can't be started
        case 'find-channel':
          if (!anyHasTalk()) return
          return setApp({ modal: useApp.getState().modal?.type === 'switcher' ? null : { type: 'switcher' } })
        case 'new-conversation':
          return (
            hasTalk(useApp.getState().activeAccountId ?? undefined) &&
            setApp({ modal: { type: 'new-conversation', kind: 'dm' } })
          )
        case 'focus-search':
          return window.dispatchEvent(new Event('hubbub:focus-search'))
        case 'toggle-sidebar':
          return toggleSidebar()
        case 'navigate':
          return navigateRooms(cmd.direction, cmd.unreadOnly)
        case 'switch-server': {
          const id = useApp.getState().accountOrder[cmd.index]
          if (id) selectAccount(id)
        }
      }
    })

    const onKey = (e: KeyboardEvent): void => {
      const mod = isMac ? e.metaKey : e.ctrlKey
      // Cmd/Ctrl+1..9 switches servers, like Mattermost's team switching
      if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const id = useApp.getState().accountOrder[Number(e.key) - 1]
        if (id) {
          e.preventDefault()
          selectAccount(id)
        }
      }
      // Select All outside a text field selects the draft in the message box, not the whole window
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && !isEditable(e.target)) {
        const box = messageBox()
        if (box) {
          e.preventDefault()
          box.focus()
          box.select()
        }
      }
      if (e.key === 'Escape' && !useApp.getState().modal && useApp.getState().rhs) {
        const target = e.target as HTMLElement
        if (target.tagName !== 'TEXTAREA' && target.tagName !== 'INPUT') closeRhs()
      }
    }
    // The message box typed in last, for Select All
    const onFocus = (e: FocusEvent): void => {
      const t = e.target as HTMLElement | null
      if (t?.matches?.('.composer textarea')) lastBox = t as HTMLTextAreaElement
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('focusin', onFocus)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('focusin', onFocus)
    }
  }, [])
}

let lastBox: HTMLTextAreaElement | null = null

function isEditable(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null
  return (
    !!t &&
    (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable)
  )
}

/** The message box to select in: the one typed in last if it's still there, else the conversation's */
function messageBox(): HTMLTextAreaElement | null {
  if (useApp.getState().modal) return null
  if (lastBox?.isConnected && !lastBox.disabled) return lastBox
  return document.querySelector<HTMLTextAreaElement>('.center .composer textarea:not(:disabled)')
}

/**
 * What each of the other parts in the middle is called when it can't be shown: the English name is the
 * part's id (logs, the automated checks), the key its name in the window's language
 */
const WORKSPACE_NAMES: Record<WorkspaceKind, [string, PartKey]> = {
  files: ['Files', 'files'],
  whiteboard: ['The whiteboard', 'whiteboard'],
  office: ['The document', 'office'],
  contacts: ['Contacts', 'contacts'],
  notes: ['Notes', 'notes'],
  tasks: ['Tasks', 'tasks'],
  deck: ['Deck', 'deck'],
  page: ['The page', 'page'],
  calls: ['Calls', 'calls'],
  mail: ['Mail', 'mail']
}

/** … and the lists in the chat's own place */
const CHAT_NAMES: Record<string, [string, PartKey]> = {
  threads: ['Threads', 'threads'],
  unread: ['Unread', 'unread'],
  drafts: ['Drafts', 'drafts'],
  today: ['Today', 'today'],
  activity: ['Activity', 'activity'],
  followup: ['Follow up', 'followup']
}

type PartKey = keyof (typeof import('./locales/en/common.json'))['parts']

/** A dialog that can't be shown is put away, so the window behind it can be used */
function dialogFailed(): void {
  setApp({ modal: null })
  showToast(t('app.dialogFailed'), 'error')
}

/** The chat in the middle, shown afresh when another conversation or list is opened */
function ChatCenter() {
  const { t } = useTranslation()
  const where = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a ? `${a.info.id}/${a.view}/${a.activeToken ?? ''}` : ''
  })
  const view = where.split('/')[1] ?? ''
  const [part, key] = CHAT_NAMES[view] ?? ['This conversation', 'conversation']
  return (
    <ErrorBoundary part={part} label={t(`parts.${key}`)} resetKey={where}>
      <Center />
    </ErrorBoundary>
  )
}

function Center() {
  const { t } = useTranslation()
  const account = useActiveAccount()
  const room = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a?.activeToken ? a.rooms[a.activeToken] : undefined
  })
  if (!account) return <main className="center" />
  if (account.view === 'threads') return <ThreadsView account={account} />
  if (account.view === 'unread') return <UnreadView account={account} />
  if (account.view === 'drafts') return <DraftsView account={account} />
  if (account.view === 'today') return <TodayView account={account} />
  if (account.view === 'activity') return <ActivityView account={account} />
  if (account.view === 'followup') return <FollowUpView account={account} />
  // Keyed so that each conversation gets fresh scroll position, composer state and drag state
  if (room) return <ChannelView key={`${account.info.id}/${room.token}`} account={account} room={room} />
  if (!account.roomsLoaded) {
    return (
      <main className="center">
        <div className="empty-state">
          {account.status === 'offline' || account.status === 'unauthorized' ? (
            <>
              <CloudOff size={56} strokeWidth={1.5} />
              <h2>{t('app.cantConnect', { server: account.info.label })}</h2>
              {account.status === 'unauthorized' ? (
                <>
                  <p>{t('app.signedOut')}</p>
                  <button className="btn btn-primary" onClick={() => signInAgain(account)}>
                    {t('app.signInAgain')}
                  </button>
                </>
              ) : isCertificateError(account.error) ? (
                <>
                  <p>{t('app.certificateNotTrusted')}</p>
                  <button className="btn btn-primary" onClick={() => void reviewCertificate(account)}>
                    {t('app.reviewCertificate')}
                  </button>
                </>
              ) : (
                <>
                  <p title={connectionProblem(account.error, account.errorStatus).detail}>
                    {t('app.keepsTrying', {
                      problem: connectionProblem(account.error, account.errorStatus).text
                    })}
                  </p>
                  <button className="btn btn-tertiary" onClick={() => void getSync(account.info.id)?.poke()}>
                    {t('app.tryNow')}
                  </button>
                </>
              )}
            </>
          ) : (
            <div className="spinner" />
          )}
        </div>
      </main>
    )
  }
  // A server without Talk, with none of its other parts switched on
  if (!serverHasTalk(account))
    return (
      <main className="center">
        <div className="empty-state">
          <LayoutGrid size={56} strokeWidth={1.5} />
          <h2>{t('noTalk.nothingTitle', { server: account.info.label })}</h2>
          <p>{t('noTalk.nothingText')}</p>
          <button
            className="btn btn-tertiary"
            onClick={() => setApp({ modal: { type: 'settings', tab: 'features' } })}
          >
            {t('noTalk.openFeatures')}
          </button>
        </div>
      </main>
    )
  return (
    <main className="center">
      <div className="empty-state">
        <MessagesSquare size={56} strokeWidth={1.5} />
        <h2>{t('app.pickConversation')}</h2>
        <p>{t('app.pickConversationHint', { key: isMac ? '⌘K' : 'Ctrl+K' })}</p>
      </div>
    </main>
  )
}

function Welcome() {
  const { t } = useTranslation()
  return (
    <div className="welcome">
      <div className="welcome-card">
        <img src={logoUrl} width={72} height={72} alt="" />
        <h1>{t('app.welcome.title')}</h1>
        <p>{t('app.welcome.text')}</p>
        <button className="btn btn-primary" onClick={() => setApp({ modal: { type: 'add-server' } })}>
          <Plus size={18} /> {t('app.welcome.addServer')}
        </button>
      </div>
    </div>
  )
}

function UpdateBanner() {
  const { t } = useTranslation()
  const update = useApp((s) => s.update)
  const [dismissed, setDismissed] = useState<string | null>(null)
  if (update.state !== 'available' && update.state !== 'downloaded') return null
  if (dismissed === update.version || (update.state === 'available' && !update.downloadUrl)) return null
  // An update that brings more than one version says so, with a way to its notes in Settings → About
  const span = update.notes.length > 1
  const vars = { version: update.version, from: update.from, count: update.notes.length }
  const whatsNew = span && (
    <button onClick={() => setApp({ modal: { type: 'settings', tab: 'about', section: 'version' } })}>
      {t('app.update.whatsNew')}
    </button>
  )
  if (update.state === 'available') {
    const url = update.downloadUrl!
    return (
      <div className="update-banner">
        {span ? t('app.update.availableSince', vars) : t('app.update.available', vars)}
        {whatsNew}
        <button onClick={() => void window.hubbub.app.openExternal(url)}>{t('app.update.download')}</button>
        <button
          className="update-dismiss"
          title={t('app.update.notNow')}
          onClick={() => setDismissed(update.version)}
        >
          <X size={14} />
        </button>
      </div>
    )
  }
  return (
    <div className="update-banner">
      {span ? t('app.update.readySince', vars) : t('app.update.ready', vars)}
      {whatsNew}
      <button onClick={() => void window.hubbub.updates.install()}>{t('app.update.restartNow')}</button>
      <button
        className="update-dismiss"
        title={t('app.update.later')}
        onClick={() => setDismissed(update.version)}
      >
        <X size={14} />
      </button>
    </div>
  )
}

export function App() {
  const { t } = useTranslation()
  useTheme()
  useShortcuts()
  const initialized = useApp((s) => s.initialized)
  const hasAccounts = useApp((s) => s.accountOrder.length > 0)
  const callExpanded = useCall((s) => !!s.active?.expanded)
  const callPoppedOut = useCall((s) => !!s.active?.poppedOut)
  const screenPicker = useCall((s) => !!s.active?.screenPicker)
  const addPeople = useCall((s) => !!s.active?.addPeople)
  // The width chosen, narrower in a narrow window
  const sidebarWidth = useShownSidebarWidth()
  const sidebarHidden = useSidebarHidden()
  // The left bar's style: the bar at the far left, or a dock under the sidebar (with the server's switcher
  // above it)
  const dockStyle = useDockStyle()
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  // The active server's calendar, when that is what it shows
  const calendar = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a?.view === 'calendar' ? a : undefined
  })
  // … with a meeting's hub in place of the calendar
  const hub = useCalendar((s) => (calendar ? s.accounts[calendar.info.id]?.hub : null))
  // … or its AI assistant
  const assistant = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a?.view === 'assistant' ? a.info.id : undefined
  })
  // … or the activity feed or Follow up, with Activity's sidebar (Calls, its third place, is a workspace)
  const activity = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a?.view === 'activity' || a?.view === 'followup' ? a.info.id : undefined
  })
  // … or Files (with a whiteboard open in the middle), Contacts or Notes
  const workspaceKey = useApp((s) => {
    const a = s.activeAccountId ? s.accounts[s.activeAccountId] : undefined
    return a &&
      [
        'files',
        'whiteboard',
        'office',
        'contacts',
        'notes',
        'tasks',
        'deck',
        'page',
        'calls',
        'mail'
      ].includes(a.view)
      ? `${a.view}/${a.info.id}`
      : ''
  })
  const workspace = workspaceKey
    ? {
        view: workspaceKey.slice(0, workspaceKey.indexOf('/')) as WorkspaceKind,
        id: workspaceKey.slice(workspaceKey.indexOf('/') + 1)
      }
    : undefined

  const modalType = useApp((s) => s.modal?.type ?? '')
  // What's in the middle, by the name people know it by; each part is contained (see ErrorBoundary)
  const [centerPart, centerKey]: [string, PartKey] = calendar
    ? hub
      ? ['The meeting', 'meeting']
      : ['Calendar', 'calendar']
    : assistant
      ? ['The assistant', 'assistant']
      : workspace
        ? WORKSPACE_NAMES[workspace.view]
        : ['Chat', 'chat']
  const place = `${centerPart}/${calendar?.info.id ?? assistant ?? workspace?.id ?? ''}`

  return (
    <div className={`app${isMac ? ' is-mac' : ''}`}>
      <ErrorBoundary part="The update notice" label={t('parts.updateNotice')} quiet>
        <UpdateBanner />
      </ErrorBoundary>
      <ErrorBoundary part="The top bar" label={t('parts.topBar')} size="button">
        <GlobalHeader />
      </ErrorBoundary>
      <ErrorBoundary part="The connection notice" label={t('parts.connectionNotice')} quiet>
        <OfflineBanner />
      </ErrorBoundary>
      <div
        className={`app-body${sidebarHidden ? ' sidebar-hidden' : ''}`}
        style={{ ['--sidebar-width' as string]: `${dragWidth ?? sidebarWidth}px` }}
      >
        {initialized && !hasAccounts ? (
          <Welcome />
        ) : (
          <>
            {!dockStyle && (
              <ErrorBoundary part="The server list" label={t('parts.serverList')} size="button">
                <ServerRail />
              </ErrorBoundary>
            )}
            {(() => {
              const sidebar = (
                <ErrorBoundary part="The sidebar" label={t('parts.sidebar')} size="column" resetKey={place}>
                  {calendar ? (
                    <CalendarSidebar />
                  ) : assistant ? (
                    <AssistantSidebar accountId={assistant} />
                  ) : workspace ? (
                    <WorkspaceSidebar accountId={workspace.id} view={workspace.view} />
                  ) : activity ? (
                    <ActivitySidebar accountId={activity} />
                  ) : (
                    <Sidebar />
                  )}
                </ErrorBoundary>
              )
              return dockStyle ? <SideColumn>{sidebar}</SideColumn> : sidebar
            })()}
            {sidebarHidden ? <SidebarReveal /> : <SidebarResizer onDrag={setDragWidth} />}
            {callExpanded && (
              <ErrorBoundary part="The call’s view" label={t('parts.callView')}>
                <CallView />
              </ErrorBoundary>
            )}
            {/* A page of the server in the middle (a whiteboard, a document) stays open behind the call */}
            <div className="app-center" style={{ display: callExpanded ? 'none' : 'contents' }}>
              {(!callExpanded || (workspace && KEPT_OPEN.includes(workspace.view))) && (
                <>
                  <ErrorBoundary part={centerPart} label={t(`parts.${centerKey}`)} resetKey={place}>
                    {calendar && hub ? (
                      <MeetingHub accountId={calendar.info.id} opened={hub} />
                    ) : calendar ? (
                      <CalendarView account={calendar} />
                    ) : assistant ? (
                      <AssistantView accountId={assistant} />
                    ) : workspace ? (
                      <WorkspaceView accountId={workspace.id} view={workspace.view} />
                    ) : (
                      <ChatCenter />
                    )}
                  </ErrorBoundary>
                  {!callExpanded && (
                    <ErrorBoundary part="The side panel" label={t('parts.sidePanel')} size="column">
                      <Rhs />
                    </ErrorBoundary>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
      <ErrorBoundary
        part="This dialog"
        label={t('parts.dialog')}
        quiet
        resetKey={modalType}
        onError={dialogFailed}
      >
        <ModalHost />
      </ErrorBoundary>
      <Toast />
      <EditedCopiesHost />
      <KeyboardShortcuts />
      <ErrorBoundary part="Incoming calls" label={t('parts.incomingCalls')} quiet>
        <IncomingCalls />
        <IncomingCallWindow />
      </ErrorBoundary>
      <ErrorBoundary part="Push to talk" label={t('parts.pushToTalk')} quiet>
        <PushToTalk />
      </ErrorBoundary>
      <ErrorBoundary part="The profile card" label={t('parts.profileCard')} quiet>
        <ProfileCardHost />
      </ErrorBoundary>
      <ErrorBoundary part="The call’s window" label={t('parts.callWindow')} quiet>
        {callPoppedOut && <CallPopout />}
        <CallMini />
      </ErrorBoundary>
      <ErrorBoundary part="The Reminders window" label={t('notify.remindersWindow')} quiet>
        <RemindersWindow />
      </ErrorBoundary>
      <ErrorBoundary part="Messages in their own windows" label={t('parts.composeWindows')} quiet>
        <ComposeWindows />
      </ErrorBoundary>
      <ErrorBoundary part="Messages read in their own windows" label={t('parts.messageWindows')} quiet>
        <MessageWindows />
      </ErrorBoundary>
      <ErrorBoundary part="The call’s pickers" label={t('parts.callPickers')} quiet>
        {screenPicker && !callPoppedOut && <ScreenPicker />}
        {addPeople && !callPoppedOut && <AddPeople />}
      </ErrorBoundary>
    </div>
  )
}
