import { useEffect, useState } from 'react'
import { FeatureSettings } from './FeatureSettings'
import { MailFilters } from './MailFilters'
import { MailIdentities, MailPreferences } from './MailPreferences'
import { OfflineMailSettings } from './OfflineMailSettings'
import { MailKeys, MailtoSetting } from './MailKeys'
import { forgetMail } from '@renderer/sync/mail'
import { hasMail } from '@renderer/sync/features'
import type { SmtpSettings } from '@shared/mail'
import { ShortcutIcon } from '../sidebar/ShortcutIcons'
import { addShortcut, editShortcut, removeShortcut } from '@renderer/sync/shortcuts'
import { isOn } from '@renderer/lib/features'
import type { RailShortcut } from '@renderer/lib/rail'
import { setSuggestionsOn } from '@renderer/sync/contact-suggestions'
import {
  Bell,
  Blocks,
  Building2,
  Mail,
  CalendarDays,
  Info,
  LayoutList,
  Monitor,
  Palette,
  Phone,
  RefreshCw,
  Copy,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react'
import {
  MAX_INVITATION_FOLDERS,
  sameImapServer,
  type DesktopSettings,
  type ImapSettings,
  type TrustedCertificate
} from '@shared/ipc'
import { THEMES } from '@renderer/lib/themes'
import { setApp, useApp } from '@renderer/store/app'
import { useExternal } from '@renderer/store/external'
import { setBackgroundBlur, switchCamera, switchMicrophone, switchSpeaker } from '@renderer/calls/call'
import { deviceLabel, playTestSound, useMediaDevices } from '@renderer/calls/devices'
import { usePrefs, type CalendarAccess, type ThemeName } from '@renderer/store/prefs'
import { useCalendar } from '@renderer/store/calendar'
import {
  mailOnlyAddresses,
  refreshCalendars,
  reloadMyAddresses,
  setCalendarAccess
} from '@renderer/sync/calendar'
import { calendarAccess, mayChange } from '@renderer/sync/calendar-access'
import { FocusSettings } from './FocusSettings'
import { AddAddress } from '../calendar/AddAddress'
import { AiSettings } from './AiSettings'
import { useSearchProviders } from '@renderer/sync/search'
import { usePush } from '@renderer/sync/push'
import { desktopNotify, useNotifyBlocked } from '@renderer/sync/desktop-notify'
import {
  chosenMailboxes,
  forgetHandledMail,
  holdsMessages,
  mailInvitationState,
  scanMail,
  setChosenMailboxes,
  setMailInvitationSource,
  setMailInvitations,
  type MailInvitationState
} from '@renderer/sync/mail-invitations'
import { clearMailDebug, mailDebugText, useMailDebug } from '@renderer/sync/mail-debug'
import { copyText } from '@renderer/sync/actions'
import { talk, type MailAccount, type MailMailbox } from '@renderer/api/talk'
import { Modal, Toggle } from '../common/Modal'
import { MicrosoftSettings } from './MicrosoftSettings'
import { ChatLayoutSettings } from './ChatLayoutSettings'

type Tab =
  | 'display'
  | 'features'
  | 'notifications'
  | 'sidebar'
  | 'calls'
  | 'calendar'
  | 'mail'
  | 'microsoft'
  | 'ai'
  | 'desktop'
  | 'advanced'
  | 'about'

const isMac = window.hubbub.platform === 'darwin'

const REPO_URL = 'https://github.com/tobberydberg/hubbub'

export function SettingsModal({ onClose, initialTab }: { onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'display')
  const prefs = usePrefs()
  const serverCount = useApp((s) => s.accountOrder.length)
  const mailOn = isOn(prefs.features, 'mail')
  const tasksOn = isOn(prefs.features, 'tasks')
  const [version, setVersion] = useState('')

  useEffect(() => {
    void window.hubbub.app.version().then(setVersion)
  }, [])

  const nav: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'display', label: 'Display', icon: <Palette size={16} /> },
    { id: 'features', label: 'Features', icon: <Blocks size={16} /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell size={16} /> },
    { id: 'sidebar', label: 'Sidebar', icon: <LayoutList size={16} /> },
    { id: 'calls', label: 'Calls', icon: <Phone size={16} /> },
    { id: 'calendar', label: 'Calendar', icon: <CalendarDays size={16} /> },
    { id: 'mail', label: 'Mail', icon: <Mail size={16} /> },
    { id: 'microsoft', label: 'Microsoft 365', icon: <Building2 size={16} /> },
    { id: 'ai', label: 'AI', icon: <Sparkles size={16} /> },
    { id: 'desktop', label: 'Desktop', icon: <Monitor size={16} /> },
    { id: 'advanced', label: 'Advanced', icon: <SlidersHorizontal size={16} /> },
    { id: 'about', label: 'About', icon: <Info size={16} /> }
  ]

  const themeOptions: { id: ThemeName; label: string }[] = [
    ...Object.entries(THEMES).map(([id, t]) => ({ id: id as ThemeName, label: t.label })),
    { id: 'system', label: 'Match system' }
  ]

  return (
    <Modal title="Settings" onClose={onClose} size="large">
      <div className="settings-layout">
        <nav className="settings-nav">
          {nav.map((n) => (
            <button key={n.id} className={tab === n.id ? 'active' : ''} onClick={() => setTab(n.id)}>
              {n.icon}
              {n.label}
            </button>
          ))}
        </nav>
        <div className="settings-panel">
          {tab === 'display' && (
            <>
              <div className="sr-title">Theme</div>
              <div className="theme-grid">
                {themeOptions.map((o) => {
                  const t = o.id === 'system' ? THEMES.denim : THEMES[o.id as keyof typeof THEMES]
                  const t2 = o.id === 'system' ? THEMES.onyx : t
                  return (
                    <button
                      key={o.id}
                      className={`theme-card${prefs.theme === o.id ? ' selected' : ''}`}
                      onClick={() => prefs.set({ theme: o.id })}
                    >
                      <div className="theme-preview">
                        <div className="tp-rail" style={{ background: t.sidebarTeamBarBg }} />
                        <div className="tp-side" style={{ background: t.sidebarBg }}>
                          <i style={{ background: t.sidebarText }} />
                          <i style={{ background: t.sidebarTextActiveBorder, opacity: 1 }} />
                          <i style={{ background: t.sidebarText }} />
                        </div>
                        <div className="tp-center" style={{ background: t2.centerChannelBg }}>
                          <i style={{ background: t2.centerChannelColor }} />
                          <i style={{ background: t2.centerChannelColor, width: '60%' }} />
                          <i
                            style={{ background: t2.buttonBg, opacity: 1, width: '30%', marginTop: 'auto' }}
                          />
                        </div>
                      </div>
                      <div className="tc-name">{o.label}</div>
                    </button>
                  )
                })}
              </div>
              <Row
                title="Collapsed reply threads"
                sub="Show replies only in the thread panel, with a reply count under the original message"
              >
                <Toggle on={prefs.collapsedThreads} onChange={(v) => prefs.set({ collapsedThreads: v })} />
              </Row>
              <Row
                title="Show link previews"
                sub="A preview under messages with a link: the page's title, description and picture, as your Nextcloud server fetches it."
              >
                <Toggle on={prefs.linkPreviews} onChange={(v) => prefs.set({ linkPreviews: v })} />
              </Row>
              <ChatLayoutSettings />
              <div className="sr-title settings-group">Left bar</div>
              <Row
                title="Larger buttons"
                sub="Bigger buttons for Chat, Calendar, Contacts, Files, Notes and the Assistant"
              >
                <Toggle on={prefs.railLarge} onChange={(v) => prefs.set({ railLarge: v })} />
              </Row>
              <Row
                title="Names under the buttons"
                sub="Each button with its name, such as “Chat” and “Files”"
              >
                <Toggle on={prefs.railLabels} onChange={(v) => prefs.set({ railLabels: v })} />
              </Row>
              <Row
                title="Simple bar for one server"
                sub={
                  serverCount === 1
                    ? 'Leave out the server’s icon and the button to add a server; its unread and mention badges go on Chat. Add a server from the menu (File → Add Server…).'
                    : 'Only with a single server: with more, the server icons are how to switch between them.'
                }
              >
                <Toggle
                  on={prefs.railSimple && serverCount === 1}
                  disabled={serverCount !== 1}
                  onChange={(v) => prefs.set({ railSimple: v })}
                />
              </Row>
              <Shortcuts />
              <Row
                title="Order of the buttons"
                sub="Drag the buttons in the left bar into the order you like."
              >
                <button
                  className="btn btn-tertiary"
                  disabled={!prefs.railOrder.length}
                  onClick={() => prefs.set({ railOrder: [] })}
                >
                  Usual order
                </button>
              </Row>
            </>
          )}

          {tab === 'notifications' && (
            <>
              <OutOfOfficeRow />
              <Row title="Desktop notifications" sub="Show a notification for direct messages and mentions">
                <Toggle
                  on={prefs.notificationsEnabled}
                  onChange={(v) => prefs.set({ notificationsEnabled: v })}
                />
              </Row>
              <Row title="Notification sound" sub="Play the system sound with notifications">
                <Toggle on={prefs.notifySound} onChange={(v) => prefs.set({ notifySound: v })} />
              </Row>
              <TestNotification />
              <FocusSettings />
              <p className="help" style={{ fontSize: 12, marginTop: 12 }}>
                Per-conversation levels (all messages, mentions only, muted) are set from the conversation's
                Info panel and are synced with Nextcloud.
              </p>
            </>
          )}

          {tab === 'features' && <FeatureSettings />}
          {tab === 'sidebar' && (
            <>
              <Row
                title="Show archived conversations"
                sub="List archived conversations in an Archived category"
              >
                <Toggle on={prefs.showArchived} onChange={(v) => prefs.set({ showArchived: v })} />
              </Row>
              <SwitcherScope />
              <p className="help" style={{ fontSize: 12, marginTop: 12 }}>
                Custom categories are stored on the server when it supports conversation tags (Talk 24+), and
                locally on this computer otherwise. Drag conversations between categories to organize them.
              </p>
            </>
          )}

          {tab === 'calls' && <CallsTab />}

          {tab === 'mail' && (
            <>
              <MailSettings />
              {mailOn && <MailPreferences />}
              {mailOn && <OfflineMailSettings />}
              {mailOn && <MailtoSetting />}
              {mailOn && <MailKeys />}
            </>
          )}
          {tab === 'calendar' && (
            <>
              <CalendarUse />
              <DefaultCalendars />
              <MyAddresses />
              <OtherCalendars />
              <MailInvitations />
              <Row title="Show week numbers" sub="In the small month, and in the week and month views">
                <Toggle
                  on={prefs.calendarWeekNumbers}
                  onChange={(v) => prefs.set({ calendarWeekNumbers: v })}
                />
              </Row>
              {tasksOn && (
                <Row
                  title="Show tasks with a due date"
                  sub="On their day, or at their time; they open in Tasks"
                >
                  <Toggle on={prefs.calendarTasks} onChange={(v) => prefs.set({ calendarTasks: v })} />
                </Row>
              )}
              <Row title="Show weekends in the week view" sub="Monday to Sunday instead of Monday to Friday">
                <Toggle on={prefs.calendarWeekends} onChange={(v) => prefs.set({ calendarWeekends: v })} />
              </Row>
              <Row
                title="Next meeting in the chat sidebar"
                sub="From 10 minutes before a meeting with a call until it ends, with Join"
              >
                <Toggle on={prefs.meetingStrip} onChange={(v) => prefs.set({ meetingStrip: v })} />
              </Row>
              <Row
                title="Create meeting notes automatically"
                sub="Opening a meeting’s hub makes its notes in Notes (category Meetings, from the template “Meeting notes”) when it has none yet. Off: the hub has a button for them."
              >
                <Toggle on={prefs.meetingNotesAuto} onChange={(v) => prefs.set({ meetingNotesAuto: v })} />
              </Row>
              <Row
                title="Let everyone invited edit the notes"
                sub="New notes of meetings you organize are shared with each person invited who is on your server, to edit in Hubbub or Nextcloud. People invited by mail get a view-only link when you share the notes. Each meeting’s hub can turn it off."
              >
                <Toggle
                  on={prefs.meetingNotesEditable}
                  onChange={(v) => prefs.set({ meetingNotesEditable: v })}
                />
              </Row>
              <Row
                title="Event reminders"
                sub="Nextcloud’s reminders for your events as desktop notifications (they stay in the notification center either way)"
              >
                <Toggle on={prefs.eventReminders} onChange={(v) => prefs.set({ eventReminders: v })} />
              </Row>
              <Row title="Count unanswered invitations" sub="On the calendar switch under the server">
                <Toggle on={prefs.invitationBadge} onChange={(v) => prefs.set({ invitationBadge: v })} />
              </Row>
            </>
          )}

          {tab === 'microsoft' && <MicrosoftSettings />}
          {tab === 'ai' && <AiSettings onClose={onClose} />}

          {tab === 'desktop' && <DesktopTab />}

          {tab === 'advanced' && (
            <>
              <Row
                title="Send messages on Ctrl/⌘+Enter"
                sub="When on, Enter inserts a new line and Ctrl/⌘+Enter sends"
              >
                <Toggle on={prefs.sendOnCtrlEnter} onChange={(v) => prefs.set({ sendOnCtrlEnter: v })} />
              </Row>
              <Row
                title="Turn emoticons into emoji"
                sub=":-) becomes 🙂 and :tada: becomes 🎉 as you type. Backspace right after brings the text back."
              >
                <Toggle on={prefs.convertEmoticons} onChange={(v) => prefs.set({ convertEmoticons: v })} />
              </Row>
              <LiveUpdates />
              <TrustedCertificates />
            </>
          )}

          {tab === 'about' && (
            <>
              <UpdateSection version={version} />
              <Row title="Source code" sub="Hubbub is open source under the Apache License 2.0">
                <button
                  className="btn btn-tertiary small"
                  onClick={() => void window.hubbub.app.openExternal(REPO_URL)}
                >
                  GitHub
                </button>
              </Row>
              <p className="help" style={{ fontSize: 12, marginTop: 12 }}>
                Hubbub is an independent project and is not affiliated with Nextcloud GmbH or Mattermost, Inc.
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

function UpdateSection({ version }: { version: string }) {
  const update = useApp((s) => s.update)
  const open = (url: string): void => void window.hubbub.app.openExternal(url)
  const whatsNew = (v: string): React.ReactNode => (
    <button className="btn-link" onClick={() => open(`${REPO_URL}/releases/tag/v${v}`)}>
      What’s new in {v}
    </button>
  )

  let text: React.ReactNode = null
  let action: React.ReactNode = (
    <button className="btn btn-tertiary small" onClick={() => void window.hubbub.updates.check()}>
      Check for updates
    </button>
  )
  switch (update.state) {
    case 'checking':
      text = 'Checking for updates…'
      action = (
        <button className="btn btn-tertiary small" disabled>
          Checking…
        </button>
      )
      break
    case 'not-available':
      text = 'You have the latest version.'
      break
    case 'available':
      if (update.downloadUrl) {
        text = (
          <>
            Version {update.version} is available. {update.note} {whatsNew(update.version)}
          </>
        )
        action = (
          <button className="btn btn-primary small" onClick={() => open(update.downloadUrl!)}>
            Download
          </button>
        )
      } else {
        text = (
          <>
            Downloading version {update.version}… {whatsNew(update.version)}
          </>
        )
        action = null
      }
      break
    case 'downloading':
      text = (
        <span className="update-progress">
          <span style={{ width: `${update.percent}%` }} />
        </span>
      )
      action = <span className="help">{update.percent}%</span>
      break
    case 'downloaded':
      text = (
        <>
          Version {update.version} is ready to install. {update.note} {whatsNew(update.version)}
        </>
      )
      action = (
        <button className="btn btn-primary small" onClick={() => void window.hubbub.updates.install()}>
          Restart now
        </button>
      )
      break
    case 'error':
      text = `Checking for updates failed: ${update.message}`
      break
    case 'unsupported':
      text = update.reason
      action = null
      break
  }
  return (
    <>
      <Row title="Hubbub" sub={`Version ${version}`}>
        {action}
      </Row>
      {text && <div className="update-text">{text}</div>}
    </>
  )
}

/** Per server: invitations that arrive in Nextcloud Mail go into the calendar */
/** The same empty list each time: a selector returning a new one makes React render forever */
const NO_SHORTCUTS: RailShortcut[] = []

/** Your shortcuts in the left bar, for the server shown: to change, remove, or add a link */
function Shortcuts() {
  const accountId = useApp((s) => s.activeAccountId)
  const label = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.info.label : ''))
  const server = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.info.serverUrl : ''))
  const list = usePrefs((s) => (accountId ? (s.railShortcuts[accountId] ?? NO_SHORTCUTS) : NO_SHORTCUTS))
  if (!accountId) return null
  return (
    <div className="setting-row shortcut-settings">
      <div className="sr-label">
        <div className="sr-title">Shortcuts{label ? ` · ${label}` : ''}</div>
        <div className="sr-sub">
          Folders, files, whiteboards, notes, conversations and pages in the left bar: add them with “Add to
          the left bar” in their menu, or a link here. Right-click one in the bar to change it.
        </div>
        {list.map((sc) => (
          <div key={sc.id} className="shortcut-row">
            <ShortcutIcon name={sc.icon} size={16} />
            <span className="shortcut-row-name">{sc.name}</span>
            <button className="link-btn" onClick={() => editShortcut(accountId, sc.id)}>
              Change
            </button>
            <button className="link-btn danger" onClick={() => removeShortcut(accountId, sc.id)}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <button
        className="btn btn-tertiary"
        onClick={() =>
          addShortcut(
            accountId,
            { kind: 'link', url: `${(server ?? '').replace(/\/+$/, '')}/apps/`, inside: true },
            ''
          )
        }
      >
        Add a link…
      </button>
    </div>
  )
}

/** Out of office for the server shown: set, change or end it (in its own dialog) */
function OutOfOfficeRow() {
  const accountId = useApp((s) => s.activeAccountId)
  const absence = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.ownAbsence : null))
  if (!accountId) return null
  return (
    <Row
      title="Out of office"
      sub={
        absence
          ? `Set from ${absence.firstDay} to ${absence.lastDay}: “${absence.status}”.`
          : 'Your absence, a mail auto-reply, Do not disturb and your calendar, in one step.'
      }
    >
      <button
        className="btn btn-tertiary"
        onClick={() => setApp({ modal: { type: 'out-of-office', accountId } })}
      >
        {absence ? 'Change…' : 'Set…'}
      </button>
    </Row>
  )
}

/** The mail account Hubbub reads (for invitations, suggested contacts and filters), per server */
function MailSettings() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = usePrefs((s) => s.mailInvitationSource)
  const suggestions = usePrefs((s) => s.contactSuggestions)
  const contactsOn = usePrefs((s) => isOn(s.features, 'contacts'))
  const [states, setStates] = useState<Record<string, MailInvitationState>>({})
  useEffect(() => {
    let alive = true
    for (const id of order) {
      void mailInvitationState(id).then((st) => alive && setStates((s) => ({ ...s, [id]: st })))
    }
    return () => {
      alive = false
    }
  }, [order])
  return (
    <>
      <p className="settings-intro">
        Mail in Hubbub, meeting invitations (Settings → Calendar), suggested contacts and mail filters use the
        mail account you choose here: Nextcloud Mail on your server, or your mail server itself (IMAP to read
        and SMTP to send).
      </p>
      {order.map((id) => {
        const st = states[id]
        const source = sources[id] ?? 'nextcloud'
        const label = order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''
        return (
          <div key={id} className="mail-server">
            <Row title={`Mail account${label}`} sub="Where Hubbub reads your mail">
              <select
                className="setting-select"
                value={source}
                onChange={(e) => setMailInvitationSource(id, e.target.value as 'nextcloud' | 'imap')}
              >
                <option value="nextcloud" disabled={st?.available === false}>
                  Nextcloud Mail{st?.available === false ? ' (not available)' : ''}
                </option>
                <option value="imap">Mail server (IMAP)</option>
              </select>
            </Row>
            {source === 'nextcloud' && st?.available === false && (
              <p className="imap-note error">{st.reason}</p>
            )}
            {source === 'imap' && <ImapSettingsForm accountId={id} full />}
            {source === 'nextcloud' && st?.available && <NextcloudMailNote accountId={id} />}
            {contactsOn && (
              <Row
                title="Suggested contacts from mail"
                sub="In Contacts: people who send you mail and aren’t in your contacts, the most mails first. Only who sent each mail is read, on this computer."
              >
                <Toggle on={!!suggestions[id]} onChange={(v) => setSuggestionsOn(id, v)} />
              </Row>
            )}
            <MailFilters accountId={id} source={source} />
          </div>
        )
      })}
    </>
  )
}

/** Nextcloud Mail's accounts are set up in Nextcloud Mail; Hubbub uses them as they are */
function NextcloudMailNote({ accountId }: { accountId: string }) {
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  return (
    <p className="imap-note">
      Mail uses your accounts, sender addresses and signatures in Nextcloud Mail.{' '}
      <button
        className="btn-link"
        onClick={() =>
          void window.hubbub.app.openNextcloud(accountId, `${server.replace(/\/+$/, '')}/apps/mail/`)
        }
      >
        Change them in Nextcloud Mail
      </button>
    </p>
  )
}

function MailInvitations() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const enabled = usePrefs((s) => s.mailInvitations)
  const sources = usePrefs((s) => s.mailInvitationSource)
  const checks = usePrefs((s) => s.mailInvitationCheck)
  const [states, setStates] = useState<Record<string, MailInvitationState>>({})
  useEffect(() => {
    let alive = true
    for (const id of order) {
      void mailInvitationState(id).then((st) => alive && setStates((s) => ({ ...s, [id]: st })))
    }
    return () => {
      alive = false
    }
  }, [order])
  return (
    <>
      {order.map((id) => {
        const st = states[id]
        const source = sources[id] ?? 'nextcloud'
        const on = !!enabled[id]
        const check = checks[id]
        const value = !on ? 'off' : source
        return (
          <div key={id}>
            <Row
              title={`Invitations from mail${order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''}`}
              sub="Meeting invitations in your inbox, and in other folders you choose (from Microsoft Teams, Outlook, Google and others), are added to your default calendar, so you can see and answer them. The mails stay unread. Checked every few minutes while Hubbub runs."
            >
              <select
                className="setting-select"
                value={value}
                onChange={(e) => {
                  const v = e.target.value as 'off' | 'nextcloud' | 'imap'
                  if (v !== 'off') setMailInvitationSource(id, v)
                  setMailInvitations(id, v !== 'off' && (v === 'imap' || st?.available !== false))
                }}
              >
                <option value="off">Off</option>
                <option value="nextcloud" disabled={st?.available === false}>
                  Nextcloud Mail{st?.available === false ? ' (not available)' : ''}
                </option>
                <option value="imap">Mail server (IMAP)</option>
              </select>
            </Row>
            {on && source === 'nextcloud' && st?.available === false && (
              <p className="imap-note error">{st.reason}</p>
            )}
            {on && source === 'nextcloud' && st?.available && <NextcloudMailFolders accountId={id} />}
            {source === 'imap' && on && <ImapSettingsForm accountId={id} />}
            {on && <CheckNow accountId={id} check={check} />}
          </div>
        )
      })}
    </>
  )
}

const folderLabel = (name: string): string => (name.toUpperCase() === 'INBOX' ? 'Inbox' : name)

/** A folder's full name for reading, "Team / Meetings" for "Team.Meetings" */
const folderPath = (name: string, delimiter?: string | null): string =>
  (delimiter ? name.split(delimiter) : [name]).map(folderLabel).join(' / ')

/** Folders as a tree: the inbox first, each folder before its subfolders, with its own name and depth */
function folderTree(
  names: string[],
  delimiter?: string | null
): { id: string; label: string; depth: number }[] {
  const parts = (name: string): string[] => (delimiter ? name.split(delimiter) : [name])
  const rank = (part: string, i: number): number => (i === 0 && part.toUpperCase() === 'INBOX' ? 0 : 1)
  return [...new Set(names)]
    .map((name) => ({ name, parts: parts(name) }))
    .sort((a, b) => {
      for (let i = 0; i < Math.min(a.parts.length, b.parts.length); i++) {
        const order = rank(a.parts[i], i) - rank(b.parts[i], i) || a.parts[i].localeCompare(b.parts[i])
        if (order) return order
      }
      return a.parts.length - b.parts.length
    })
    .map(({ name, parts }) => ({
      id: name,
      label: folderLabel(parts[parts.length - 1]),
      depth: parts.length - 1
    }))
}

/** Folders to tick; the last one ticked can't be unticked */
function FolderChecklist({
  items,
  chosen,
  onChange
}: {
  items: { id: string; label: string; depth?: number }[]
  chosen: string[]
  onChange: (next: string[]) => void
}) {
  const full = chosen.length >= MAX_INVITATION_FOLDERS
  return (
    <div className="folder-checklist">
      {items.map((f) => {
        const on = chosen.includes(f.id)
        return (
          <label key={f.id} className="folder-check" style={{ paddingLeft: 6 + (f.depth ?? 0) * 18 }}>
            <input
              type="checkbox"
              checked={on}
              disabled={on ? chosen.length === 1 : full}
              onChange={(e) =>
                onChange(
                  items
                    .map((i) => i.id)
                    .filter((id) => (id === f.id ? e.target.checked : chosen.includes(id)))
                )
              }
            />
            {f.label}
          </label>
        )
      })}
    </div>
  )
}

/** Which Nextcloud Mail folders are looked through for invitations: the inbox, unless more are chosen */
function NextcloudMailFolders({ accountId }: { accountId: string }) {
  // Re-render when the choice changes
  usePrefs((s) => s.mailInvitationMailboxes[accountId])
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<{ account: MailAccount; mailboxes: MailMailbox[] }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Loaded at once, for the folders' names in the summary
  useEffect(() => {
    if (mail) return
    let alive = true
    const api = talk(accountId)
    void (async () => {
      try {
        const accounts = await api.mailAccounts()
        const all = await Promise.all(
          accounts.map(async (account) => ({
            account,
            mailboxes: (await api.mailMailboxes(account.id)).mailboxes
          }))
        )
        if (alive) setMail(all)
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      alive = false
    }
  }, [mail, accountId])

  const chosenNames = usePrefs.getState().mailInvitationMailboxes[accountId] ?? {}
  const summary = mail
    ? mail.flatMap(({ account, mailboxes }) => {
        const chosen = chosenMailboxes(accountId, account.id, mailboxes)
        const delimiter = chosen.find((m) => m.delimiter)?.delimiter
        return folderTree(
          chosen.map((m) => m.name),
          delimiter
        ).map((f) => folderPath(f.id, delimiter))
      })
    : Object.values(chosenNames)
        .flat()
        .map((name) => folderPath(name))
  const unique = [...new Set(summary.length ? summary : ['Inbox'])]

  return (
    <div className="mail-folders">
      <div className="mail-folders-summary">
        <span className="imap-note">Looks in {unique.join(', ')}</span>
        <button className="btn-link" onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Choose folders…'}
        </button>
      </div>
      {open &&
        (error ? (
          <p className="imap-note error">{error}</p>
        ) : !mail ? (
          <p className="imap-note">Loading folders…</p>
        ) : (
          mail.map(({ account, mailboxes }) => {
            const usable = mailboxes.filter(holdsMessages)
            return (
              <div key={account.id}>
                {mail.length > 1 && <div className="mail-folders-account">{account.emailAddress}</div>}
                <FolderChecklist
                  items={folderTree(
                    usable.map((m) => m.name),
                    usable.find((m) => m.delimiter)?.delimiter
                  )}
                  chosen={chosenMailboxes(accountId, account.id, mailboxes).map((m) => m.name)}
                  onChange={(next) => setChosenMailboxes(accountId, account.id, next)}
                />
              </div>
            )
          })
        ))}
    </div>
  )
}

/** "Check now", and what the last check found */
function CheckNow({
  accountId,
  check
}: {
  accountId: string
  check?: { at: number; error?: string; added?: number; changed?: number }
}) {
  const [busy, setBusy] = useState(false)
  const [debug, setDebug] = useState(false)
  const run = async (): Promise<void> => {
    setBusy(true)
    await scanMail(accountId)
    setBusy(false)
  }
  const time = check
    ? new Date(check.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : ''
  const found = !check
    ? ''
    : [
        check.added ? `${check.added} new ${check.added === 1 ? 'invitation' : 'invitations'}` : '',
        check.changed ? `${check.changed} updated` : ''
      ]
        .filter(Boolean)
        .join(', ') || 'nothing new'
  return (
    <div className="imap-check">
      <button className="btn btn-tertiary small" disabled={busy} onClick={() => void run()}>
        <RefreshCw size={14} className={busy ? 'spin' : undefined} /> {busy ? 'Checking…' : 'Check now'}
      </button>
      {check && !busy && (
        <span className={`imap-note${check.error ? ' error' : ''}`}>
          {check.error ? `Last check at ${time} failed: ${check.error}` : `Last checked ${time}: ${found}`}
        </span>
      )}
      <button className="btn-link imap-debug-toggle" onClick={() => setDebug(!debug)}>
        {debug ? 'Hide debug' : 'Show debug'}
      </button>
      {debug && <MailDebug accountId={accountId} busy={busy} onRun={() => void run()} />}
    </div>
  )
}

/** The last hour of what the checks did, to find out why an invitation didn't show up */
function MailDebug({ accountId, busy, onRun }: { accountId: string; busy: boolean; onRun: () => void }) {
  const entries = useMailDebug(accountId)
  return (
    <div className="mail-debug">
      <div className="mail-debug-actions">
        <span className="imap-note">What the checks did in the last hour, newest first.</span>
        <button
          className="btn btn-tertiary small"
          disabled={!entries.length}
          onClick={() => void copyText(mailDebugText(entries), 'Debug log copied')}
        >
          <Copy size={14} /> Copy
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={busy}
          title="Forget which mails were handled and check all mail of the last 30 days again. Invitations already in the calendar are recognised and not added twice."
          onClick={() => {
            forgetHandledMail(accountId)
            onRun()
          }}
        >
          <RefreshCw size={14} /> Look at all mail again
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={!entries.length}
          onClick={() => clearMailDebug(accountId)}
        >
          Clear
        </button>
      </div>
      <div className="mail-debug-list">
        {entries.length === 0 ? (
          <div className="imap-note">Nothing yet. Press Check now.</div>
        ) : (
          entries.map((e, i) => (
            <div key={`${e.at}-${i}`} className={`mail-debug-entry${e.level === 'error' ? ' error' : ''}`}>
              <span className="mail-debug-time">{new Date(e.at).toLocaleTimeString()}</span>
              <span>{e.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

const DEFAULT_PORT = { tls: 993, starttls: 143, none: 143 } as const

/** The mail server to read invitations from; the password is kept in the system keychain */
const SMTP_PORT = { tls: 465, starttls: 587, none: 25 } as const

/**
 * The mail server Hubbub reads (IMAP), and with `full` (Mail) also your address and the server to send
 * with (SMTP). Settings can be found from the address.
 */
function ImapSettingsForm({ accountId, full }: { accountId: string; full?: boolean }) {
  const [config, setConfig] = useState<ImapSettings>({
    host: '',
    port: 993,
    security: 'tls',
    username: '',
    folders: ['INBOX']
  })
  // The settings the saved password was given for
  const [saved, setSaved] = useState<ImapSettings | null>(null)
  const [password, setPassword] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [smtpSaved, setSmtpSaved] = useState(false)
  const [folders, setFolders] = useState<{ names: string[]; delimiter?: string } | null>(null)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<'test' | 'save' | 'find' | null>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    void window.hubbub.imap.get(accountId).then((c) => {
      if (!c) return
      const { hasPassword, hasSmtpPassword, ...settings } = c
      setConfig(settings)
      if (hasPassword) setSaved(settings)
      setSmtpSaved(!!hasSmtpPassword)
    })
  }, [accountId])

  const smtp = config.smtp
  const changeSmtp = (patch: Partial<SmtpSettings>): void =>
    change({
      smtp: {
        host: '',
        port: 587,
        security: 'starttls',
        username: '',
        ownPassword: false,
        ...config.smtp,
        ...patch
      }
    })

  /** Fills in the servers found for the address */
  const find = async (): Promise<void> => {
    const email = config.email?.trim()
    if (!email) return
    setBusy('find')
    setStatus(null)
    const found = await window.hubbub.mail.discover(email).catch(() => null)
    setBusy(null)
    if (!found?.imap) {
      setStatus({ ok: false, text: 'No settings were found for this address. Enter them yourself.' })
      return
    }
    change({
      host: found.imap.host,
      port: found.imap.port,
      security: found.imap.security,
      username: found.imap.username,
      ...(found.smtp
        ? {
            smtp: {
              host: found.smtp.host,
              port: found.smtp.port,
              security: found.smtp.security,
              username: found.smtp.username === found.imap.username ? '' : found.smtp.username,
              ownPassword: false
            }
          }
        : {})
    })
    setStatus({ ok: true, text: `Settings found (from ${found.via}). Enter your password and save.` })
  }

  const change = (patch: Partial<ImapSettings>): void => {
    setConfig((c) => ({ ...c, ...patch }))
    setDirty(true)
    setStatus(null)
  }
  // Another server, port, security or user needs the password again
  const keepsPassword = !!saved && sameImapServer(saved, config)
  const ready = !!config.host.trim() && !!config.username.trim() && (keepsPassword || !!password)
  const pass = password ? password : undefined

  const sending = full && !!smtp?.host.trim()
  const smtpPass = smtp?.ownPassword ? smtpPassword || undefined : pass

  const test = async (): Promise<boolean> => {
    setBusy('test')
    const r = await window.hubbub.imap.test(accountId, config, pass)
    if (r.folders) setFolders({ names: r.folders, delimiter: r.delimiter })
    if (!r.ok) {
      setBusy(null)
      setStatus({ ok: false, text: r.error ?? 'Couldn’t connect' })
      return false
    }
    if (sending && smtp) {
      const t = await window.hubbub.mail.testSmtp(accountId, smtp, smtpPass)
      setBusy(null)
      if (!t.ok) {
        setStatus({ ok: false, text: `Reading works, but sending doesn’t: ${t.error ?? 'couldn’t connect'}` })
        return false
      }
      setStatus({ ok: true, text: 'Connected. Hubbub can read and send your mail.' })
      return true
    }
    setBusy(null)
    setStatus({
      ok: true,
      text: `Connected. Hubbub can read ${config.folders.map((f) => folderPath(f, r.delimiter)).join(', ')}.`
    })
    return true
  }

  const save = async (): Promise<void> => {
    if (!(await test())) return
    setBusy('save')
    try {
      await window.hubbub.imap.set(
        accountId,
        sending ? config : { ...config, smtp: full ? undefined : config.smtp },
        pass,
        smtp?.ownPassword && smtpPassword ? smtpPassword : undefined
      )
      setSaved(config)
      setPassword('')
      setSmtpPassword('')
      if (smtp?.ownPassword) setSmtpSaved(true)
      setDirty(false)
      setStatus({ ok: true, text: full ? 'Saved.' : 'Saved. Checking for invitations now.' })
      forgetMail(accountId)
      void hasMail(accountId, true)
      void scanMail(accountId)
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
    setBusy(null)
  }

  return (
    <div className="imap-form">
      {full && (
        <div className="imap-grid">
          <label className="imap-wide">
            <span>Your name</span>
            <input
              className="input"
              placeholder="As people see it"
              value={config.name ?? ''}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          <label className="imap-wide imap-email">
            <span>Email address</span>
            <span className="imap-email-row">
              <input
                className="input"
                placeholder="you@example.com"
                value={config.email ?? ''}
                onChange={(e) => change({ email: e.target.value.trim() })}
              />
              <button
                className="btn btn-tertiary small"
                disabled={!config.email?.includes('@') || !!busy}
                title="Look up the servers for this address (asks only the address’s own domain)"
                onClick={() => void find()}
              >
                {busy === 'find' ? 'Looking…' : 'Find settings'}
              </button>
            </span>
          </label>
        </div>
      )}
      {full && <div className="imap-section-title">Incoming mail (IMAP)</div>}
      <div className="imap-grid">
        <label className="imap-host">
          <span>Server</span>
          <input
            className="input"
            placeholder="imap.example.com"
            value={config.host}
            onChange={(e) => change({ host: e.target.value })}
          />
        </label>
        <label>
          <span>Security</span>
          <select
            className="input"
            value={config.security}
            onChange={(e) => {
              const security = e.target.value as ImapSettings['security']
              change({ security, port: DEFAULT_PORT[security] })
            }}
          >
            <option value="tls">SSL/TLS</option>
            <option value="starttls">STARTTLS</option>
            <option value="none">None (unencrypted)</option>
          </select>
        </label>
        <label>
          <span>Port</span>
          <input
            className="input"
            type="number"
            value={config.port}
            onChange={(e) => change({ port: Number(e.target.value) })}
          />
        </label>
        <label className="imap-wide">
          <span>User name</span>
          <input
            className="input"
            autoComplete="off"
            value={config.username}
            onChange={(e) => change({ username: e.target.value })}
          />
        </label>
        <label className="imap-wide">
          <span>Password</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder={
              keepsPassword ? 'Saved; type to change' : saved ? 'Type it again for this server' : ''
            }
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setDirty(true)
              setStatus(null)
            }}
          />
        </label>
        <div className="imap-wide imap-folders">
          <span>{full ? 'Folders for invitations' : 'Folders'}</span>
          {folders ? (
            <FolderChecklist
              items={folderTree([...config.folders, ...folders.names], folders.delimiter)}
              chosen={config.folders}
              onChange={(next) => change({ folders: next })}
            />
          ) : (
            <div className="mail-folders-summary">
              <span className="imap-note">{config.folders.map((f) => folderPath(f)).join(', ')}</span>
              <button className="btn-link" disabled={!ready || !!busy} onClick={() => void test()}>
                {busy === 'test' ? 'Connecting…' : 'Choose folders…'}
              </button>
            </div>
          )}
        </div>
      </div>
      {full && (
        <>
          <div className="imap-section-title">Outgoing mail (SMTP)</div>
          <div className="imap-grid">
            <label className="imap-host">
              <span>Server</span>
              <input
                className="input"
                placeholder="smtp.example.com"
                value={smtp?.host ?? ''}
                onChange={(e) => changeSmtp({ host: e.target.value })}
              />
            </label>
            <label>
              <span>Security</span>
              <select
                className="input"
                value={smtp?.security ?? 'starttls'}
                onChange={(e) => {
                  const security = e.target.value as SmtpSettings['security']
                  changeSmtp({ security, port: SMTP_PORT[security] })
                }}
              >
                <option value="tls">SSL/TLS</option>
                <option value="starttls">STARTTLS</option>
                <option value="none">None (unencrypted)</option>
              </select>
            </label>
            <label>
              <span>Port</span>
              <input
                className="input"
                type="number"
                value={smtp?.port ?? 587}
                onChange={(e) => changeSmtp({ port: Number(e.target.value) })}
              />
            </label>
            <label className="imap-wide">
              <span>User name</span>
              <input
                className="input"
                autoComplete="off"
                placeholder="The same as for incoming mail"
                value={smtp?.username ?? ''}
                onChange={(e) => changeSmtp({ username: e.target.value })}
              />
            </label>
            <label className="imap-wide imap-checkbox">
              <input
                type="checkbox"
                checked={!!smtp?.ownPassword}
                onChange={(e) => changeSmtp({ ownPassword: e.target.checked })}
              />
              <span>Another password for sending</span>
            </label>
            {smtp?.ownPassword && (
              <label className="imap-wide">
                <span>Password for sending</span>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  placeholder={smtpSaved ? 'Saved; type to change' : ''}
                  value={smtpPassword}
                  onChange={(e) => {
                    setSmtpPassword(e.target.value)
                    setDirty(true)
                    setStatus(null)
                  }}
                />
              </label>
            )}
            <label className="imap-wide imap-checkbox">
              <input
                type="checkbox"
                checked={config.saveSent !== false}
                onChange={(e) => change({ saveSent: e.target.checked ? undefined : false })}
              />
              <span>
                Keep a copy of sent mail in Sent (turn off when the server does it itself, as Gmail does)
              </span>
            </label>
          </div>
        </>
      )}
      {(config.security === 'none' || (full && smtp?.security === 'none' && !!smtp.host)) && (
        <p className="imap-note error">
          Your password and mail go over the network unencrypted. Use this only for a server on your own
          computer or network.
        </p>
      )}
      <div className="imap-actions">
        <button className="btn btn-tertiary small" disabled={!ready || !!busy} onClick={() => void test()}>
          {busy === 'test' ? 'Connecting…' : 'Test connection'}
        </button>
        <button
          className="btn btn-primary small"
          disabled={!ready || !!busy || (!dirty && keepsPassword)}
          onClick={() => void save()}
        >
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        {status && <span className={`imap-status${status.ok ? ' ok' : ' error'}`}>{status.text}</span>}
      </div>
      <p className="imap-note">
        {full
          ? 'For invitations and suggested contacts Hubbub only reads, so mails stay unread; in Mail, what you do (reading, moving, deleting, sending) happens on the server, as in any mail app. The passwords are kept in your system’s keychain.'
          : 'Hubbub opens the folders read-only, so nothing changes on the server and mails stay unread. The password is kept in your system’s keychain.'}
      </p>
      {full && saved && (
        <MailIdentities
          accountId={accountId}
          email={config.email || (config.username.includes('@') ? config.username : '')}
          name={config.name ?? ''}
        />
      )}
    </div>
  )
}

/** Per server: the addresses your calendar knows as yours, and adding one */
/** Per server: calendars from elsewhere (a link, iCloud, CalDAV) shown in its calendar */
function OtherCalendars() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = useExternal((s) => s.sources)
  const status = useExternal((s) => s.status)
  const KIND = { link: 'Calendar link', icloud: 'iCloud', caldav: 'CalDAV' }
  return (
    <>
      {order.map((id) => {
        const mine = sources.filter((s) => s.accountId === id)
        return (
          <div key={id} className="setting-row other-calendars">
            <div className="sr-label">
              <div className="sr-title">
                Calendars from elsewhere{order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''}
              </div>
              <div className="sr-sub">
                Your Google, iCloud or Outlook calendar beside your Nextcloud calendars, read by Hubbub on
                this computer: they never go through Nextcloud. Optionally, their busy time is copied into a
                Nextcloud calendar, without details.
              </div>
              {mine.map((s) => {
                const st = status[s.id]
                return (
                  <div key={s.id} className="other-calendar">
                    <span
                      className="other-calendar-dot"
                      style={{ background: s.kind === 'link' ? s.color : undefined }}
                    />
                    <span className="other-calendar-name">{s.name}</span>
                    <span className="other-calendar-note">
                      {KIND[s.kind]} · {s.where}
                      {s.busy ? ' · busy time to Nextcloud' : ''}
                    </span>
                    {(st?.error || st?.busy?.error) && (
                      <span className="other-calendar-error" title={st.error ?? st.busy?.error}>
                        {st.error ? 'Couldn’t be checked' : 'Busy time failed'}
                      </span>
                    )}
                    <button
                      className="ev-btn light"
                      onClick={() =>
                        setApp({ modal: { type: 'calendar-source', accountId: id, sourceId: s.id } })
                      }
                    >
                      Change…
                    </button>
                  </div>
                )
              })}
              <button
                className="ev-btn light other-calendar-add"
                onClick={() => setApp({ modal: { type: 'calendar-source', accountId: id } })}
              >
                Add a calendar…
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}

function MyAddresses() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <>
      {order.map((id) => (
        <MyAddressesFor
          key={id}
          accountId={id}
          label={order.length > 1 ? accounts[id]?.info.label : undefined}
        />
      ))}
    </>
  )
}

function MyAddressesFor({ accountId, label }: { accountId: string; label?: string }) {
  const [list, setList] = useState<string[]>([])
  const [adding, setAdding] = useState('')
  const reload = (): void => void reloadMyAddresses(accountId).then(setList)
  useEffect(reload, [accountId])
  const mailOnly = mailOnlyAddresses(accountId)
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adding.trim())
  return (
    <div className="setting-row my-addresses">
      <div className="sr-label">
        <div className="sr-title">Your email addresses{label ? ` · ${label}` : ''}</div>
        <div className="sr-sub">
          Invitations to these are yours, and you can edit the meetings you organize from them. Hubbub also
          counts your aliases in Nextcloud Mail, but Nextcloud only emails answers and meeting changes from
          your account’s addresses: add an alias to your account for that.
        </div>
        <div className="my-address-list">
          {list
            .filter((a) => !mailOnly.includes(a))
            .map((a) => (
              <span key={a} className="my-address">
                {a}
              </span>
            ))}
        </div>
        {mailOnly.length > 0 && (
          <div className="my-address-mail">
            {mailOnly.map((a) => (
              <div key={a} className="my-address-mail-row">
                <span className="my-address">{a}</span>
                <span className="my-address-note">Nextcloud Mail alias</span>
                <AddAddress accountId={accountId} email={a} label="Add to account" onDone={reload} />
              </div>
            ))}
          </div>
        )}
        <div className="my-address-add">
          <input
            className="input"
            placeholder="another.address@example.com"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          />
          {valid && (
            <AddAddress
              accountId={accountId}
              email={adding.trim()}
              label="Add"
              onDone={() => {
                setAdding('')
                reload()
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

/** Per server: the calendar new events go into */
const ACCESS: { value: CalendarAccess; label: string; sub: string }[] = [
  {
    value: 'full',
    label: 'View and change',
    sub: 'Create, change, move and delete events, and answer invitations'
  },
  {
    value: 'answer',
    label: 'View and answer invitations',
    sub: 'Yes, Maybe and No to invitations; events aren’t created, changed or deleted'
  },
  {
    value: 'view',
    label: 'View only',
    sub: 'Hubbub doesn’t change anything in your calendars (and adds no invitations from mail or busy time)'
  },
  {
    value: 'off',
    label: 'Off',
    sub: 'No calendar in Hubbub: no calendar view, meetings in Today, next-meeting strip or invitations'
  }
]

/** What Hubbub does with each server's calendars, from hiding them to everything */
function CalendarUse() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const chosen = usePrefs((s) => s.calendarAccess)
  return (
    <>
      {order.map((id) => {
        const value = chosen[id] ?? 'full'
        const label = order.length > 1 ? `Calendar on ${accounts[id]?.info.label ?? id}` : 'Calendar'
        return (
          <Row key={id} title={label} sub={ACCESS.find((a) => a.value === value)?.sub}>
            <select
              className="setting-select"
              value={value}
              onChange={(e) => setCalendarAccess(id, e.target.value as CalendarAccess)}
            >
              {ACCESS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </Row>
        )
      })}
    </>
  )
}

function DefaultCalendars() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const calendars = useCalendar((s) => s.accounts)
  const chosen = usePrefs((s) => s.defaultCalendars)
  // Only where Hubbub creates events
  usePrefs((s) => s.calendarAccess)
  const shown = order.filter((id) => mayChange(calendarAccess(id)))
  useEffect(() => {
    for (const id of order) if (!useCalendar.getState().accounts[id]?.calendars) void refreshCalendars(id)
  }, [order])
  return (
    <>
      {shown.map((id) => {
        const writable = (calendars[id]?.calendars ?? []).filter((c) => c.writable)
        const current = writable.find((c) => c.href === chosen[id]) ?? writable.find((c) => !c.sharedBy)
        return (
          <Row
            key={id}
            title="Default calendar for new events"
            sub={shown.length > 1 ? accounts[id]?.info.label : undefined}
          >
            <select
              className="setting-select"
              value={current?.href ?? ''}
              disabled={!writable.length}
              onChange={(e) => {
                usePrefs.getState().set({ defaultCalendars: { ...chosen, [id]: e.target.value } })
              }}
            >
              {!writable.length && <option value="">Loading…</option>}
              {writable.map((c) => (
                <option key={c.href} value={c.href}>
                  {c.name}
                  {c.sharedBy ? ` (${c.sharedBy})` : ''}
                </option>
              ))}
            </select>
          </Row>
        )
      })}
    </>
  )
}

/** Whether each server's push server (notify_push) keeps Hubbub up to date */
function LiveUpdates() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const connected = usePush((s) => s.connected)
  return (
    <Row
      title="Live updates"
      sub="With Nextcloud’s push server (notify_push), new notifications and calendar and task changes arrive at once; otherwise Hubbub checks every few seconds."
    >
      <span className="help" style={{ textAlign: 'right' }}>
        {order.map((id) => (
          <div key={id}>
            {order.length > 1 ? `${accounts[id]?.info.label}: ` : ''}
            {connected[id] ? 'connected' : 'not available'}
          </div>
        ))}
      </span>
    </Row>
  )
}

/** What Cmd+K searches besides conversations and people, from the search providers of the server */
function SwitcherScope() {
  const activeId = useApp((s) => s.activeAccountId)
  const providers = useSearchProviders(activeId ?? undefined)
  const scope = usePrefs((s) => s.switcherSearch)
  const offered = (providers ?? []).filter((p) => p.id !== 'talk-conversations')
  const toggle = (id: string, on: boolean): void =>
    usePrefs.getState().set({ switcherSearch: on ? [...scope, id] : scope.filter((x) => x !== id) })
  return (
    <div className="setting-row column">
      <div className="sr-label">
        <div className="sr-title">Cmd+K also finds</div>
        <div className="sr-sub">
          Besides conversations and people. Results come from your Nextcloud’s search, on the server you’re
          on.
        </div>
      </div>
      {!providers ? (
        <p className="help">Asking the server…</p>
      ) : (
        <div className="scope-choices">
          {offered.map((p) => (
            <label key={p.id} className="perm-row">
              <input
                type="checkbox"
                checked={scope.includes(p.id)}
                onChange={(e) => toggle(p.id, e.target.checked)}
              />
              {p.name}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function CallsTab() {
  const prefs = usePrefs()
  const devices = useMediaDevices()
  // Changes apply right away, also to a running call
  const select = (
    value: string | null,
    list: MediaDeviceInfo[],
    onChange: (id: string | null) => unknown
  ): React.ReactNode => (
    <select
      className="setting-select"
      value={value ?? ''}
      onChange={(e) => void onChange(e.target.value || null)}
    >
      <option value="">System default</option>
      {list.map((d, i) => (
        <option key={d.deviceId} value={d.deviceId}>
          {deviceLabel(d, i)}
        </option>
      ))}
    </select>
  )
  return (
    <>
      <Row
        title="Ring for incoming calls"
        sub="Rings and shows a notification when a call starts. Not while you are on Do not disturb."
      >
        <Toggle on={prefs.ringForCalls} onChange={(v) => prefs.set({ ringForCalls: v })} />
      </Row>
      <Row
        title="Show call options before a call"
        sub="Pick devices, check your camera and sound, and choose how the call shows, before starting or joining."
      >
        <Toggle on={prefs.callSetup} onChange={(v) => prefs.set({ callSetup: v })} />
      </Row>
      <Row title="Show calls" sub="Where a call shows when it starts">
        <select
          className="setting-select"
          value={prefs.callStartView}
          onChange={(e) => prefs.set({ callStartView: e.target.value as typeof prefs.callStartView })}
        >
          <option value="sidebar">In the sidebar</option>
          <option value="expanded">In the window</option>
          <option value="popout">In its own window</option>
        </select>
      </Row>
      <Row title="Microphone">{select(prefs.microphoneId, devices.microphones, switchMicrophone)}</Row>
      <Row title="Camera">{select(prefs.cameraId, devices.cameras, switchCamera)}</Row>
      <Row
        title="Blur my background"
        sub="Others see you sharp and your surroundings blurred. Done on this computer; also in the call controls."
      >
        <Toggle on={prefs.backgroundBlur} onChange={(v) => void setBackgroundBlur(v)} />
      </Row>
      <Row
        title="Noise suppression"
        sub="Filters out steady background noise from your microphone. Turn it off for music. From the next call on."
      >
        <Toggle on={prefs.noiseSuppression} onChange={(v) => prefs.set({ noiseSuppression: v })} />
      </Row>
      <Row title="Push to talk" sub="While you’re muted in a call, hold Space to talk">
        <Toggle on={prefs.pushToTalk} onChange={(v) => prefs.set({ pushToTalk: v })} />
      </Row>
      <Row
        title="Share recordings in the chat"
        sub="When a call you recorded is ready (and its transcript or summary), post it in the conversation right away. Otherwise Hubbub notifies you and asks."
      >
        <Toggle on={prefs.shareRecordings} onChange={(v) => prefs.set({ shareRecordings: v })} />
      </Row>
      <Row title="Speaker">
        <span className="cs-row">
          {select(prefs.speakerId, devices.speakers, switchSpeaker)}
          <button className="btn btn-tertiary small" onClick={() => void playTestSound(prefs.speakerId)}>
            Test
          </button>
        </span>
      </Row>
      {devices.unnamed && (
        <p className="help" style={{ fontSize: 12 }}>
          Device names show up after your first call.
        </p>
      )}
    </>
  )
}

function DesktopTab() {
  const [settings, setSettings] = useState<DesktopSettings | null>(null)
  useEffect(() => {
    void window.hubbub.app.getSettings().then(setSettings)
  }, [])
  if (!settings) return null
  const change = (patch: Partial<DesktopSettings>): void =>
    void window.hubbub.app.setSettings(patch).then(setSettings)
  return (
    <>
      <Row
        title="Start Hubbub when you log in"
        sub="Opens in the background so you get notifications right away"
      >
        <Toggle on={settings.openAtLogin} onChange={(v) => change({ openAtLogin: v })} />
      </Row>
      {!isMac && (
        <Row
          title="Keep running in the background"
          sub="Closing the window keeps Hubbub in the notification area, so you still get notifications. Quit from the tray icon."
        >
          <Toggle on={settings.runInBackground} onChange={(v) => change({ runInBackground: v })} />
        </Row>
      )}
      <Row
        title="Check spelling"
        sub={
          isMac
            ? 'Uses the macOS spell checker and its languages'
            : 'Uses the languages of your system. On Linux, dictionaries are downloaded from Google when first needed.'
        }
      >
        <Toggle on={settings.spellcheck} onChange={(v) => change({ spellcheck: v })} />
      </Row>
    </>
  )
}

function TrustedCertificates() {
  const [list, setList] = useState<TrustedCertificate[]>([])
  useEffect(() => {
    void window.hubbub.certificates.list().then(setList)
  }, [])
  return (
    <>
      <div className="sr-title" style={{ marginTop: 20 }}>
        Trusted certificates
      </div>
      {!list.length && (
        <p className="help" style={{ fontSize: 12 }}>
          None. When a server uses a self-signed or company-internal certificate, Hubbub asks before trusting
          it.
        </p>
      )}
      {list.map((c) => (
        <Row key={c.host} title={c.host} sub={`Trusted ${new Date(c.trustedAt * 1000).toLocaleDateString()}`}>
          <button
            className="btn btn-tertiary small"
            onClick={() => void window.hubbub.certificates.remove(c.host).then(setList)}
          >
            Remove
          </button>
        </Row>
      ))}
    </>
  )
}

/** Sends a test notification and says what the system did with it */
function TestNotification() {
  const blocked = useNotifyBlocked((s) => s.reason)
  const [state, setState] = useState<'idle' | 'sending' | 'shown'>('idle')
  const send = async (): Promise<void> => {
    setState('sending')
    const result = await desktopNotify({
      title: 'Hubbub',
      body: 'Notifications are working 🎉',
      silent: !usePrefs.getState().notifySound
    })
    setState(result.shown ? 'shown' : 'idle')
  }
  return (
    <>
      <Row title="Test" sub="Send a test notification to check your system settings">
        <button className="btn btn-tertiary small" disabled={state === 'sending'} onClick={() => void send()}>
          {state === 'sending' ? 'Sending…' : 'Send test'}
        </button>
      </Row>
      {state === 'shown' && !blocked && (
        <p className="help notify-result">
          Sent. If nothing showed up, check that Focus or Do Not Disturb is off, and the notification style
          for Hubbub in the system settings.
        </p>
      )}
      {blocked && (
        <p className="help notify-result error-text">
          {blocked}{' '}
          <button className="link-btn" onClick={() => void window.hubbub.notify.openSettings()}>
            Open notification settings
          </button>
        </p>
      )}
    </>
  )
}
