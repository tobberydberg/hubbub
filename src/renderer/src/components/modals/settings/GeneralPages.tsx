import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { THEMES, themeLabel } from '@renderer/lib/themes'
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
import { CallViewSettings } from './CallViewSettings'
import { EventReminderStyle } from './EventReminderStyle'
import { More, Row, Section } from './ui'

// Settings → Appearance, Notifications, and Chat and calls.

export function AppearancePage() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  const serverCount = useApp((s) => s.accountOrder.length)
  const themeOptions: { id: ThemeName; label: string }[] = [
    ...Object.keys(THEMES).map((id) => ({ id: id as ThemeName, label: themeLabel(id as ThemeName) })),
    { id: 'system', label: themeLabel('system') }
  ]
  return (
    <>
      <LanguageSection />
      <Section page="appearance" id="theme">
        <div className="theme-grid">
          {themeOptions.map((o) => {
            const th = o.id === 'system' ? THEMES.denim : THEMES[o.id as keyof typeof THEMES]
            const t2 = o.id === 'system' ? THEMES.onyx : th
            return (
              <button
                key={o.id}
                className={`theme-card${prefs.theme === o.id ? ' selected' : ''}`}
                onClick={() => prefs.set({ theme: o.id })}
              >
                <div className="theme-preview">
                  <div className="tp-rail" style={{ background: th.sidebarTeamBarBg }} />
                  <div className="tp-side" style={{ background: th.sidebarBg }}>
                    <i style={{ background: th.sidebarText }} />
                    <i style={{ background: th.sidebarTextActiveBorder, opacity: 1 }} />
                    <i style={{ background: th.sidebarText }} />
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
        <Row title={t('appearance.collapsedThreads.title')} sub={t('appearance.collapsedThreads.sub')}>
          <Toggle on={prefs.collapsedThreads} onChange={(v) => prefs.set({ collapsedThreads: v })} />
        </Row>
        <Row title={t('appearance.linkPreviews.title')} sub={t('appearance.linkPreviews.sub')}>
          <Toggle on={prefs.linkPreviews} onChange={(v) => prefs.set({ linkPreviews: v })} />
        </Row>
      </Section>
      <Section page="appearance" id="left-bar">
        <Row title={t('appearance.railLarge.title')} sub={t('appearance.railLarge.sub')}>
          <Toggle on={prefs.railLarge} onChange={(v) => prefs.set({ railLarge: v })} />
        </Row>
        <Row title={t('appearance.railLabels.title')} sub={t('appearance.railLabels.sub')}>
          <Toggle on={prefs.railLabels} onChange={(v) => prefs.set({ railLabels: v })} />
        </Row>
        <Row
          title={t('appearance.railSimple.title')}
          sub={serverCount === 1 ? t('appearance.railSimple.subOne') : t('appearance.railSimple.subMany')}
        >
          <Toggle
            on={prefs.railSimple && serverCount === 1}
            disabled={serverCount !== 1}
            onChange={(v) => prefs.set({ railSimple: v })}
          />
        </Row>
        <Shortcuts />
        <More>
          <Row title={t('appearance.railOrder.title')} sub={t('appearance.railOrder.sub')}>
            <button
              className="btn btn-tertiary"
              disabled={!prefs.railOrder.length}
              onClick={() => prefs.set({ railOrder: [] })}
            >
              {t('appearance.railOrder.reset')}
            </button>
          </Row>
        </More>
      </Section>
      <Section page="appearance" id="conversation-list" intro={t('appearance.conversationListIntro')}>
        <Row title={t('appearance.showArchived.title')} sub={t('appearance.showArchived.sub')}>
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
  const { t } = useTranslation(['settings', 'common'])
  const accountId = useApp((s) => s.activeAccountId)
  const label = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.info.label : ''))
  const server = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.info.serverUrl : ''))
  const list = usePrefs((s) => (accountId ? (s.railShortcuts[accountId] ?? NO_SHORTCUTS) : NO_SHORTCUTS))
  if (!accountId) return null
  return (
    <div className="setting-row shortcut-settings">
      <div className="sr-label">
        <div className="sr-title">
          {label ? t('appearance.shortcuts.titleServer', { server: label }) : t('appearance.shortcuts.title')}
        </div>
        <div className="sr-sub">{t('appearance.shortcuts.sub')}</div>
        {list.map((sc) => (
          <div key={sc.id} className="shortcut-row">
            <ShortcutIcon name={sc.icon} size={16} />
            <span className="shortcut-row-name">{sc.name}</span>
            <button className="link-btn" onClick={() => editShortcut(accountId, sc.id)}>
              {t('common:actions.change')}
            </button>
            <button className="link-btn danger" onClick={() => removeShortcut(accountId, sc.id)}>
              {t('common:actions.remove')}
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
        {t('appearance.shortcuts.add')}
      </button>
    </div>
  )
}

export function NotificationsPage() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  const mailOn = isOn(prefs.features, 'mail')
  return (
    <>
      <OutOfOffice />
      <Section page="notifications" id="desktop" intro={t('notifications.desktopIntro')}>
        <Row title={t('notifications.desktop.title')} sub={t('notifications.desktop.sub')}>
          <Toggle on={prefs.notificationsEnabled} onChange={(v) => prefs.set({ notificationsEnabled: v })} />
        </Row>
        <Row title={t('notifications.sound.title')} sub={t('notifications.sound.sub')}>
          <Toggle on={prefs.notifySound} onChange={(v) => prefs.set({ notifySound: v })} />
        </Row>
        <Row title={t('notifications.ringForCalls.title')} sub={t('notifications.ringForCalls.sub')}>
          <Toggle on={prefs.ringForCalls} onChange={(v) => prefs.set({ ringForCalls: v })} />
        </Row>
        {mailOn && (
          <Row title={t('notifications.mailNotify.title')} sub={t('notifications.mailNotify.sub')}>
            <Toggle on={prefs.mailNotify} onChange={(v) => prefs.set({ mailNotify: v })} />
          </Row>
        )}
        <Row title={t('notifications.eventReminders.title')} sub={t('notifications.eventReminders.sub')}>
          <Toggle on={prefs.eventReminders} onChange={(v) => prefs.set({ eventReminders: v })} />
        </Row>
        <EventReminderStyle />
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
  const { t } = useTranslation('settings')
  const accountId = useApp((s) => s.activeAccountId)
  const absence = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.ownAbsence : null))
  if (!accountId) return null
  return (
    <Section page="notifications" id="out-of-office">
      <Row
        title={t('notifications.outOfOffice.title')}
        sub={
          absence
            ? t('notifications.outOfOffice.set', {
                from: absence.firstDay,
                to: absence.lastDay,
                status: absence.status
              })
            : t('notifications.outOfOffice.sub')
        }
      >
        <button
          className="btn btn-tertiary"
          onClick={() => setApp({ modal: { type: 'out-of-office', accountId } })}
        >
          {absence ? t('notifications.outOfOffice.changeButton') : t('notifications.outOfOffice.setButton')}
        </button>
      </Row>
    </Section>
  )
}

/** Sends a test notification and says what the system did with it */
function TestNotification() {
  const { t } = useTranslation(['settings', 'common'])
  const blocked = useNotifyBlocked((s) => s.reason)
  const [state, setState] = useState<'idle' | 'sending' | 'shown'>('idle')
  const send = async (): Promise<void> => {
    setState('sending')
    const result = await desktopNotify({
      title: 'Hubbub',
      body: t('notifications.test.body'),
      silent: !usePrefs.getState().notifySound
    })
    setState(result.shown ? 'shown' : 'idle')
  }
  return (
    <>
      <Row title={t('notifications.test.title')} sub={t('notifications.test.sub')}>
        <button className="btn btn-tertiary small" disabled={state === 'sending'} onClick={() => void send()}>
          {state === 'sending' ? t('common:status.sending') : t('notifications.test.send')}
        </button>
      </Row>
      {state === 'shown' && !blocked && <p className="help notify-result">{t('notifications.test.sent')}</p>}
      {blocked && (
        <p className="help notify-result error-text">
          {blocked}{' '}
          <button className="link-btn" onClick={() => void window.hubbub.notify.openSettings()}>
            {t('notifications.test.openSettings')}
          </button>
        </p>
      )}
    </>
  )
}

export function ChatPage() {
  const { t } = useTranslation('settings')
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
      <option value="">{t('chat.systemDefault')}</option>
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
        <Row title={t('chat.sendOnCtrlEnter.title')} sub={t('chat.sendOnCtrlEnter.sub')}>
          <Toggle on={prefs.sendOnCtrlEnter} onChange={(v) => prefs.set({ sendOnCtrlEnter: v })} />
        </Row>
        <Row title={t('chat.convertEmoticons.title')} sub={t('chat.convertEmoticons.sub')}>
          <Toggle on={prefs.convertEmoticons} onChange={(v) => prefs.set({ convertEmoticons: v })} />
        </Row>
      </Section>
      <Section page="chat" id="calls">
        <Row title={t('chat.callSetup.title')} sub={t('chat.callSetup.sub')}>
          <Toggle on={prefs.callSetup} onChange={(v) => prefs.set({ callSetup: v })} />
        </Row>
        <Row title={t('chat.callStartView.title')} sub={t('chat.callStartView.sub')}>
          <select
            className="setting-select"
            value={prefs.callStartView}
            onChange={(e) => prefs.set({ callStartView: e.target.value as typeof prefs.callStartView })}
          >
            <option value="sidebar">{t('chat.callStartView.sidebar')}</option>
            <option value="expanded">{t('chat.callStartView.expanded')}</option>
            <option value="popout">{t('chat.callStartView.popout')}</option>
          </select>
        </Row>
        <CallViewSettings />
        <More>
          <Row title={t('chat.shareRecordings.title')} sub={t('chat.shareRecordings.sub')}>
            <Toggle on={prefs.shareRecordings} onChange={(v) => prefs.set({ shareRecordings: v })} />
          </Row>
        </More>
      </Section>
      <Section page="chat" id="devices" intro={devices.unnamed ? t('chat.devicesUnnamed') : undefined}>
        <Row title={t('chat.microphone')}>
          {select(prefs.microphoneId, devices.microphones, switchMicrophone)}
        </Row>
        <Row title={t('chat.camera')}>{select(prefs.cameraId, devices.cameras, switchCamera)}</Row>
        <Row title={t('chat.speaker')}>
          <span className="cs-row">
            {select(prefs.speakerId, devices.speakers, switchSpeaker)}
            <button className="btn btn-tertiary small" onClick={() => void playTestSound(prefs.speakerId)}>
              {t('chat.testSpeaker')}
            </button>
          </span>
        </Row>
        <Row title={t('chat.backgroundBlur.title')} sub={t('chat.backgroundBlur.sub')}>
          <Toggle on={prefs.backgroundBlur} onChange={(v) => void setBackgroundBlur(v)} />
        </Row>
        <Row title={t('chat.noiseSuppression.title')} sub={t('chat.noiseSuppression.sub')}>
          <Toggle on={prefs.noiseSuppression} onChange={(v) => prefs.set({ noiseSuppression: v })} />
        </Row>
        <Row title={t('chat.pushToTalk.title')} sub={t('chat.pushToTalk.sub')}>
          <Toggle on={prefs.pushToTalk} onChange={(v) => prefs.set({ pushToTalk: v })} />
        </Row>
      </Section>
    </>
  )
}
