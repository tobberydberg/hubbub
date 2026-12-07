import { useState } from 'react'
import { THEMES } from '@renderer/lib/themes'
import type { RailShortcut } from '@renderer/lib/rail'
import { isOn } from '@renderer/lib/features'
import { setApp, useApp } from '@renderer/store/app'
import { usePrefs, type ThemeName } from '@renderer/store/prefs'
import { setBackgroundBlur, switchCamera, switchMicrophone, switchSpeaker } from '@renderer/calls/call'
import { deviceLabel, playTestSound, useMediaDevices } from '@renderer/calls/devices'
import { desktopNotify, useNotifyBlocked } from '@renderer/sync/desktop-notify'
import { addShortcut, editShortcut, removeShortcut } from '@renderer/sync/shortcuts'
import { Toggle } from '../../common/Modal'
import { ShortcutIcon } from '../../sidebar/ShortcutIcons'
import { ChatLayoutSettings } from '../ChatLayoutSettings'
import { FocusSettings } from '../FocusSettings'
import { LanguageSection } from './LanguageSection'
import { More, Row, Section } from './ui'

// Settings → Appearance, Notifications, and Chat and calls.

export function AppearancePage() {
  const prefs = usePrefs()
  const serverCount = useApp((s) => s.accountOrder.length)
  const themeOptions: { id: ThemeName; label: string }[] = [
    ...Object.entries(THEMES).map(([id, t]) => ({ id: id as ThemeName, label: t.label })),
    { id: 'system', label: 'Match system' }
  ]
  return (
    <>
      <LanguageSection />
      <Section page="appearance" id="theme">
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
                    <i style={{ background: t2.buttonBg, opacity: 1, width: '30%', marginTop: 'auto' }} />
                  </div>
                </div>
                <div className="tc-name">{o.label}</div>
              </button>
            )
          })}
        </div>
      </Section>
      <Section page="appearance" id="conversations">
        <ChatLayoutSettings />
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
      </Section>
      <Section page="appearance" id="left-bar">
        <Row
          title="Larger buttons"
          sub="Bigger buttons for Chat, Calendar, Contacts, Files, Notes and the Assistant"
        >
          <Toggle on={prefs.railLarge} onChange={(v) => prefs.set({ railLarge: v })} />
        </Row>
        <Row title="Names under the buttons" sub="Each button with its name, such as “Chat” and “Files”">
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
        <More>
          <Row title="Order of the buttons" sub="Drag the buttons in the left bar into the order you like.">
            <button
              className="btn btn-tertiary"
              disabled={!prefs.railOrder.length}
              onClick={() => prefs.set({ railOrder: [] })}
            >
              Usual order
            </button>
          </Row>
        </More>
      </Section>
      <Section
        page="appearance"
        id="conversation-list"
        intro="Custom categories are stored on the server when it supports conversation tags (Talk 24+), and locally on this computer otherwise. Drag conversations between categories to organize them."
      >
        <Row title="Show archived conversations" sub="List archived conversations in an Archived category">
          <Toggle on={prefs.showArchived} onChange={(v) => prefs.set({ showArchived: v })} />
        </Row>
      </Section>
    </>
  )
}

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

export function NotificationsPage() {
  const prefs = usePrefs()
  const mailOn = isOn(prefs.features, 'mail')
  return (
    <>
      <OutOfOffice />
      <Section
        page="notifications"
        id="desktop"
        intro="Per-conversation levels (all messages, mentions only, muted) are set from the conversation’s Info panel and are synced with Nextcloud."
      >
        <Row title="Desktop notifications" sub="Show a notification for direct messages and mentions">
          <Toggle on={prefs.notificationsEnabled} onChange={(v) => prefs.set({ notificationsEnabled: v })} />
        </Row>
        <Row title="Notification sound" sub="Play the system sound with notifications">
          <Toggle on={prefs.notifySound} onChange={(v) => prefs.set({ notifySound: v })} />
        </Row>
        <Row
          title="Ring for incoming calls"
          sub="Rings and shows a notification when a call starts. Not while you are on Do not disturb."
        >
          <Toggle on={prefs.ringForCalls} onChange={(v) => prefs.set({ ringForCalls: v })} />
        </Row>
        {mailOn && (
          <Row title="Notify me of new mail" sub="A desktop notification for new messages in your inbox.">
            <Toggle on={prefs.mailNotify} onChange={(v) => prefs.set({ mailNotify: v })} />
          </Row>
        )}
        <Row
          title="Event reminders"
          sub="Nextcloud’s reminders for your events as desktop notifications (they stay in the notification center either way)"
        >
          <Toggle on={prefs.eventReminders} onChange={(v) => prefs.set({ eventReminders: v })} />
        </Row>
        <TestNotification />
      </Section>
      <Section page="notifications" id="focus">
        <FocusSettings />
      </Section>
    </>
  )
}

/** Out of office for the server shown: set, change or end it (in its own dialog) */
function OutOfOffice() {
  const accountId = useApp((s) => s.activeAccountId)
  const absence = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.ownAbsence : null))
  if (!accountId) return null
  return (
    <Section page="notifications" id="out-of-office">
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
    </Section>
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

export function ChatPage() {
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
      <Section page="chat" id="writing">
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
      </Section>
      <Section page="chat" id="calls">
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
        <More>
          <Row
            title="Share recordings in the chat"
            sub="When a call you recorded is ready (and its transcript or summary), post it in the conversation right away. Otherwise Hubbub notifies you and asks."
          >
            <Toggle on={prefs.shareRecordings} onChange={(v) => prefs.set({ shareRecordings: v })} />
          </Row>
        </More>
      </Section>
      <Section
        page="chat"
        id="devices"
        intro={devices.unnamed ? 'Device names show up after your first call.' : undefined}
      >
        <Row title="Microphone">{select(prefs.microphoneId, devices.microphones, switchMicrophone)}</Row>
        <Row title="Camera">{select(prefs.cameraId, devices.cameras, switchCamera)}</Row>
        <Row title="Speaker">
          <span className="cs-row">
            {select(prefs.speakerId, devices.speakers, switchSpeaker)}
            <button className="btn btn-tertiary small" onClick={() => void playTestSound(prefs.speakerId)}>
              Test
            </button>
          </span>
        </Row>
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
      </Section>
    </>
  )
}
