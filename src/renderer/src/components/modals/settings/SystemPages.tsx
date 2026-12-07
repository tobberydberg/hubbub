import { useEffect, useState } from 'react'
import type { DesktopSettings, TrustedCertificate } from '@shared/ipc'
import { isOn } from '@renderer/lib/features'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { usePush } from '@renderer/sync/push'
import { useSearchProviders } from '@renderer/sync/search'
import { Toggle } from '../../common/Modal'
import { FeatureRow, SearchSettings } from '../FeatureSettings'
import { MailtoSetting } from '../MailKeys'
import { DiagnosticsSettings } from './Diagnostics'
import { KeychainWarning } from './KeychainWarning'
import { Row, Section } from './ui'
import { dateLocale } from '@renderer/lib/locale'

// Settings → Search, Desktop, Advanced and About.

const isMac = window.hubbub.platform === 'darwin'

const REPO_URL = 'https://github.com/tobberydberg/hubbub'

export function SearchPage() {
  const key = isMac ? '⌘K' : 'Ctrl+K'
  return (
    <>
      <Section
        page="search"
        id="find-channel"
        intro={`Find channel (${key}, or the button above the conversations) jumps to a conversation or person. It can find more, from your Nextcloud’s search.`}
      >
        <SwitcherScope />
      </Section>
      <Section
        page="search"
        id="top-search"
        intro="What the search at the top of the window looks through as you type. Parts that are off in Features aren’t searched."
      >
        <SearchSettings />
      </Section>
    </>
  )
}

/** What Find channel searches besides conversations and people, from the search providers of the server */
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
        <div className="sr-title">Find channel also finds</div>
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

export function DesktopPage() {
  const mailOn = usePrefs((s) => isOn(s.features, 'mail'))
  const [settings, setSettings] = useState<DesktopSettings | null>(null)
  useEffect(() => {
    void window.hubbub.app.getSettings().then(setSettings)
  }, [])
  const change = (patch: Partial<DesktopSettings>): void =>
    void window.hubbub.app.setSettings(patch).then(setSettings)
  return (
    <>
      {settings && (
        <Section page="desktop" id="startup">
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
        </Section>
      )}
      <Section page="desktop" id="menubar">
        <FeatureRow id="menubar" />
      </Section>
      {mailOn && (
        <Section page="desktop" id="mail-app">
          <MailtoSetting />
        </Section>
      )}
      {settings && (
        <Section page="desktop" id="spelling">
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
        </Section>
      )}
    </>
  )
}

export function AdvancedPage() {
  return (
    <>
      <KeychainWarning />
      <Section page="advanced" id="live-updates">
        <LiveUpdates />
      </Section>
      <Section
        page="advanced"
        id="certificates"
        intro="When a server uses a self-signed or company-internal certificate, Hubbub asks before trusting it. The ones you trusted:"
      >
        <TrustedCertificates />
      </Section>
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

function TrustedCertificates() {
  const [list, setList] = useState<TrustedCertificate[]>([])
  useEffect(() => {
    void window.hubbub.certificates.list().then(setList)
  }, [])
  return (
    <>
      {!list.length && <p className="help">None.</p>}
      {list.map((c) => (
        <Row
          key={c.host}
          title={c.host}
          sub={`Trusted ${new Date(c.trustedAt * 1000).toLocaleDateString(dateLocale())}`}
        >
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

export function AboutPage() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    void window.hubbub.app.version().then(setVersion)
  }, [])
  return (
    <>
      <AboutVersion version={version} />
      <Section page="about" id="diagnostics">
        <DiagnosticsSettings />
      </Section>
    </>
  )
}

function AboutVersion({ version }: { version: string }) {
  return (
    <Section page="about" id="version">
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
    </Section>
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
