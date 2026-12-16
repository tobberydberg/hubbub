import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Activity,
  BookUser,
  Calendar,
  FolderOpen,
  ListTodo,
  Mail,
  MessagesSquare,
  NotebookPen,
  Sparkles,
  SquareKanban,
  Sun
} from 'lucide-react'
import type { MsAccountInfo, MsPart } from '@shared/microsoft'
import { toolTypes } from '@renderer/lib/ai-tasks'
import { connectionProblem } from '@renderer/lib/connection'
import type { PartWithSettings } from '@renderer/lib/part-settings'
import { modeOrder, shortcutKey, type ModeId, type RailShortcut } from '@renderer/lib/rail'
import { activityPlaces, isActivityPlace } from '@renderer/lib/server-parts'
import { setApp, useApp, type AccountState } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { updateContacts } from '@renderer/store/contacts'
import { useFiles } from '@renderer/store/files'
import { useMail } from '@renderer/store/mail'
import { useMicrosoft } from '@renderer/store/microsoft'
import { useNotes } from '@renderer/store/notes'
import { usePrefs } from '@renderer/store/prefs'
import { useThreadPrefs } from '@renderer/store/threads'
import { showActivity, showHomeList, showView } from '@renderer/sync/actions'
import { useAiTaskTypes } from '@renderer/sync/ai'
import { showAssistant } from '@renderer/sync/assistant'
import { openInvitations, showCalendar } from '@renderer/sync/calendar'
import { useCalendarAccess } from '@renderer/sync/calendar-access'
import { useMissedCalls } from '@renderer/sync/call-log'
import { accountTotals } from '@renderer/sync/engine'
import { useFeature, useFeatureOn, useHasTalk } from '@renderer/sync/features'
import { useFollowUpDue } from '@renderer/sync/followup'
import { loadMail, showMail } from '@renderer/sync/mail'
import { enterHub } from '@renderer/sync/microsoft'
import { openShortcut, shortcutShown } from '@renderer/sync/shortcuts'
import { ShortcutIcon } from './ShortcutIcons'

// The buttons of the left bar (and of the dock under the sidebar), as one list both styles draw: the server's
// parts (Today, Chat, Mail, Calendar, Activity, …) and your shortcuts in the order chosen, only those the server has and that
// are switched on, each with what it opens and its badge. With a Microsoft account's hub shown, its Mail,
// Calendar and Contacts instead.

/** A count on a button (all are red) */
export interface RailBadge {
  n: number
  /** What needs you (missed calls, mentions, follow-ups due): also shown on More when it's under it */
  alert: boolean
  title: string
}

export interface RailItem {
  /** A part (ModeId) or a shortcut (sc:…), as in railOrder */
  id: string
  /** Its name, under the button and in More */
  title: string
  /** For screen readers and the tooltip, when that says more ("Assistant (AI)") */
  label: string
  icon: (size: number) => ReactNode
  /** Its icon's usual size (larger buttons add to it) */
  size: number
  /** It's what's shown */
  on: boolean
  open: () => void
  badge?: RailBadge
  /** Something unread, without a count */
  dot?: boolean
  /** Today's date on the calendar's icon */
  date?: boolean
  /** Whether the server is connected, on Chat (or Today without Talk) in the simple bar (without the server's
   *  own button) */
  status?: ReactNode
  shortcut?: RailShortcut
  /** A part with settings of its own (see PartSettings) */
  part?: PartWithSettings
  /** A Microsoft account's part: always shown, not moved */
  fixed?: boolean
}

/** Whether the server is connected: a dot when it isn't (red signed out, amber connecting) */
export function ServerStatus({ a }: { a: AccountState }) {
  const { t } = useTranslation()
  if (a.status === 'online') return null
  return (
    <span
      className={`server-status ${a.status === 'connecting' ? 'connecting' : a.status === 'unauthorized' ? 'unauthorized' : ''}`}
      title={
        a.status === 'unauthorized'
          ? t('rail.signedOut')
          : !a.error
            ? t('rail.connecting')
            : connectionProblem(a.error, a.errorStatus).text
      }
    />
  )
}

/** A badge's count as shown */
export const countText = (n: number): string => (n > 99 ? '99+' : String(n))

const VIEWS = {
  contacts: { icon: BookUser },
  files: { icon: FolderOpen },
  notes: { icon: NotebookPen },
  tasks: { icon: ListTodo },
  deck: { icon: SquareKanban }
}

/** The chat's views: a conversation, and its lists at the top of its sidebar */
const CHAT_VIEWS: string[] = ['room', 'threads', 'unread', 'drafts']

/** The same empty list each time: a selector returning a new one makes React render forever */
const NO_SHORTCUTS: RailShortcut[] = []

/**
 * A server's buttons in the order chosen, only those shown: parts it has and that are on, and shortcuts
 * that can open there. `simple`: the simple bar, whose Chat says whether the server is connected.
 */
export function useServerItems(a: AccountState | undefined, simple = false): RailItem[] {
  const { t } = useTranslation()
  const id = a?.info.id ?? ''
  const railOrder = usePrefs((s) => s.railOrder)
  const shortcuts = usePrefs((s) => (id ? (s.railShortcuts[id] ?? NO_SHORTCUTS) : NO_SHORTCUTS))
  const features = usePrefs((s) => s.features)
  const invitationBadge = usePrefs((s) => s.invitationBadge)
  const talk = useHasTalk(id || undefined)
  const todayOn = useFeatureOn('today')
  const callsOn = useFeature(id, 'calls')
  const missed = useMissedCalls(id)
  const followUpOn = useFeatureOn('followup')
  const followUpDue = useFollowUpDue(id || undefined)
  const calendarAccess = useCalendarAccess(id)
  // The invitations waiting for an answer change with the calendar's
  useCalendar((s) => s.accounts[id]?.invitations)
  const views = {
    contacts: useFeature(id, 'contacts'),
    files: useFeature(id, 'files'),
    notes: useFeature(id, 'notes'),
    tasks: useFeature(id, 'tasks'),
    deck: useFeature(id, 'deck')
  }
  const mail = useFeature(id, 'mail')
  const unreadMail = useMail((s) => s.unread[id] ?? 0)
  const aiTypes = useAiTaskTypes(id || undefined)
  const assistantOn = useFeatureOn('assistant')
  // Activity gathers the activity feed, Follow up and the calls: shown while any of them is
  const activity = activityPlaces(features, talk).length > 0
  // In a Microsoft account's hub none of the server's parts is the one shown
  const inHub = !!useMicrosoft((st) => st.hub)
  // A shortcut's being shown lives in Files' and Notes' state too
  useFiles((s) => s.accounts[id]?.place)
  useNotes((s) => s.accounts[id]?.open?.id)
  // The badges count unread threads too, which change with what's loaded and read
  useApp((s) => s.chats)
  useThreadPrefs((s) => s.seen)
  if (!a) return []

  const view = a.view
  const isOn = (m: ModeId): boolean => {
    if (inHub) return false
    switch (m) {
      case 'chat':
        return CHAT_VIEWS.includes(view)
      case 'activity':
        return isActivityPlace(view)
      case 'files':
        return view === 'files' || view === 'whiteboard' || view === 'office'
      default:
        return view === m
    }
  }
  const { mentions, unread } = accountTotals(a)
  const items: RailItem[] = []
  const order = modeOrder(
    railOrder,
    shortcuts.map((s) => s.id)
  )
  for (const m of order) {
    if (m.startsWith('sc:')) {
      const shortcut = shortcuts.find((s) => shortcutKey(s.id) === m)
      // A conversation's shortcut, on a server without Talk (any more): nothing to open
      if (!shortcut || (!talk && shortcut.target.kind === 'conversation')) continue
      items.push({
        id: m,
        title: shortcut.name,
        label: shortcut.name,
        icon: (size) => <ShortcutIcon name={shortcut.icon} size={size} />,
        size: 18,
        on: shortcutShown(a, shortcut),
        open: () => openShortcut(id, shortcut),
        shortcut
      })
      continue
    }
    const mode = m as ModeId
    const on = isOn(mode)
    const base = { id: m, on, part: mode === 'activity' || mode === 'today' ? undefined : mode }
    switch (mode) {
      case 'today':
        if (!todayOn) break
        items.push({
          ...base,
          part: undefined,
          title: t('apps.today'),
          label: t('apps.today'),
          icon: (size) => <Sun size={size} strokeWidth={1.75} />,
          size: 18,
          open: () => showHomeList(id, 'today'),
          // Without Talk there's no Chat to say whether the server is connected
          status: simple && !talk ? <ServerStatus a={a} /> : undefined
        })
        break
      case 'chat':
        if (!talk) break
        items.push({
          ...base,
          title: t('apps.chat'),
          label: t('apps.chat'),
          icon: (size) => <MessagesSquare size={size} />,
          size: 17,
          open: () => showCalendar(id, false),
          badge:
            mentions > 0
              ? { n: mentions, alert: true, title: t('rail.mentions', { count: mentions }) }
              : undefined,
          dot: unread && !mentions,
          status: simple ? <ServerStatus a={a} /> : undefined
        })
        break
      case 'activity': {
        if (!activity) break
        // Missed calls since the calls were last looked at, and what's due in Follow up
        const missedNow = callsOn ? missed : 0
        const due = followUpOn ? followUpDue : 0
        const count = missedNow + due
        items.push({
          ...base,
          part: undefined,
          title: t('apps.activity'),
          label: t('apps.activity'),
          icon: (size) => <Activity size={size} strokeWidth={1.75} />,
          size: 18,
          open: () => showActivity(id),
          badge: count
            ? {
                n: count,
                alert: true,
                title: [
                  missedNow && t('rail.missedCalls', { count: missedNow }),
                  due && t('sidebar.followUpDue', { count: due })
                ]
                  .filter(Boolean)
                  .join(', ')
              }
            : undefined
        })
        break
      }
      case 'calendar': {
        if (calendarAccess === 'off') break
        const invitations = invitationBadge ? openInvitations(id).length : 0
        items.push({
          ...base,
          title: t('apps.calendar'),
          label: t('apps.calendar'),
          icon: (size) => <Calendar size={size} strokeWidth={1.75} />,
          size: 19,
          date: true,
          open: () => showCalendar(id, true),
          badge: invitations
            ? { n: invitations, alert: false, title: t('rail.invitations', { count: invitations }) }
            : undefined
        })
        break
      }
      case 'mail':
        if (!mail && !on) break
        items.push({
          ...base,
          title: t('apps.mail'),
          label: t('apps.mail'),
          icon: (size) => <Mail size={size} strokeWidth={1.75} />,
          size: 18,
          open: () => showMail(id),
          badge:
            unreadMail > 0
              ? { n: unreadMail, alert: false, title: t('rail.unreadMail', { count: unreadMail }) }
              : undefined
        })
        break
      case 'assistant':
        if (!assistantOn || (!on && (!aiTypes || !toolTypes(aiTypes).length))) break
        items.push({
          ...base,
          title: t('rail.assistant'),
          label: t('rail.assistantAi'),
          icon: (size) => <Sparkles size={size} strokeWidth={1.75} />,
          size: 18,
          open: () => showAssistant(id)
        })
        break
      default: {
        if (!views[mode]) break
        const Icon = VIEWS[mode].icon
        items.push({
          ...base,
          title: t(`apps.${mode}`),
          label: t(`apps.${mode}`),
          icon: (size) => <Icon size={size} strokeWidth={1.75} />,
          size: 18,
          open: () => showView(id, mode)
        })
      }
    }
  }
  return items
}

const HUB_PARTS: { id: MsPart; Icon: typeof Mail; view: 'mail' | 'calendar' | 'contacts' }[] = [
  { id: 'mail', Icon: Mail, view: 'mail' },
  { id: 'calendar', Icon: Calendar, view: 'calendar' },
  { id: 'contacts', Icon: BookUser, view: 'contacts' }
]

/** Opens a Microsoft account's hub at one of its parts. What it shows is read with its server. */
export function openHubPart(a: MsAccountInfo, part: MsPart): void {
  enterHub(a.id, () => {
    if (part === 'mail') {
      // Read again: the hub shows only its account
      showView(a.serverId, 'mail')
      void loadMail(a.serverId)
    } else if (part === 'calendar') showCalendar(a.serverId, true)
    else {
      showView(a.serverId, 'contacts')
      updateContacts(a.serverId, (c) => {
        c.filter = { kind: 'all' }
        c.open = null
        c.editing = null
      })
    }
  })
}

/** A Microsoft account's parts that show in its hub */
export const hubParts = (a: MsAccountInfo): MsPart[] =>
  HUB_PARTS.filter((p) => a.parts[p.id]).map((p) => p.id)

/** The Microsoft accounts shown as hubs of their own, with a server of yours */
export function useHubs(): MsAccountInfo[] {
  const accounts = useMicrosoft((s) => s.accounts)
  const servers = useApp((s) => s.accounts)
  return accounts.filter((a) => a.mode === 'hub' && servers[a.serverId])
}

/** The hub shown: its Mail, Calendar and Contacts; null when no hub is */
export function useHubItems(): RailItem[] | null {
  const { t } = useTranslation()
  const hubId = useMicrosoft((s) => s.hub)
  const hub = useHubs().find((a) => a.id === hubId)
  const view = useApp((s) => (hub ? s.accounts[hub.serverId]?.view : undefined))
  if (!hub) return null
  return HUB_PARTS.filter((p) => hub.parts[p.id]).map((p) => ({
    id: `ms:${p.id}`,
    title: t(`apps.${p.view}`),
    label: t(`apps.${p.view}`),
    icon: (size) => <p.Icon size={size} strokeWidth={1.75} />,
    size: 18,
    on: view === p.view,
    open: () => openHubPart(hub, p.id),
    fixed: true
  }))
}

/** The buttons shown now: the hub's when one is shown, else the server's */
export function useRailItems(a: AccountState | undefined, simple = false): RailItem[] {
  const server = useServerItems(a, simple)
  const hub = useHubItems()
  return hub ?? server
}

/** Opens Settings where the left bar is set up */
export function openRailSettings(): void {
  setApp({ modal: { type: 'settings', tab: 'appearance', section: 'left-bar' } })
}
