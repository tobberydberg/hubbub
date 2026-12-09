import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { FilesOpenSettings } from './FilesOpenSettings'
import { Row, Section } from './ui'
import { dateLocale } from '@renderer/lib/locale'

// Settings → Search, Desktop, Advanced and About.

const isMac = window.hubbub.platform === 'darwin'

const REPO_URL = 'https://github.com/tobberydberg/hubbub'

export function SearchPage() {
  const { t } = useTranslation('settings')
  const key = isMac ? '⌘K' : 'Ctrl+K'
  return (
    <>
      <Section page="search" id="find-channel" intro={t('searchPage.findChannelIntro', { key })}>
        <SwitcherScope />
      </Section>
      <Section page="search" id="top-search" intro={t('searchPage.topSearchIntro')}>
        <SearchSettings />
      </Section>
    </>
  )
}

/** What Find channel searches besides conversations and people, from the search providers of the server */
function SwitcherScope() {
  const { t } = useTranslation('settings')
  const activeId = useApp((s) => s.activeAccountId)
  const providers = useSearchProviders(activeId ?? undefined)
  const scope = usePrefs((s) => s.switcherSearch)
  const offered = (providers ?? []).filter((p) => p.id !== 'talk-conversations')
  const toggle = (id: string, on: boolean): void =>
    usePrefs.getState().set({ switcherSearch: on ? [...scope, id] : scope.filter((x) => x !== id) })
  return (
    <div className="setting-row column">
      <div className="sr-label">
        <div className="sr-title">{t('searchPage.switcher.title')}</div>
        <div className="sr-sub">{t('searchPage.switcher.sub')}</div>
      </div>
      {!providers ? (
        <p className="help">{t('searchPage.switcher.asking')}</p>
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
  const { t } = useTranslation('settings')
  const mailOn = usePrefs((s) => isOn(s.features, 'mail'))
  const filesOn = usePrefs((s) => isOn(s.features, 'files'))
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
          <Row title={t('desktop.openAtLogin.title')} sub={t('desktop.openAtLogin.sub')}>
            <Toggle on={settings.openAtLogin} onChange={(v) => change({ openAtLogin: v })} />
          </Row>
          {!isMac && (
            <Row title={t('desktop.runInBackground.title')} sub={t('desktop.runInBackground.sub')}>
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
            title={t('desktop.spellcheck.title')}
            sub={isMac ? t('desktop.spellcheck.subMac') : t('desktop.spellcheck.subOther')}
          >
            <Toggle on={settings.spellcheck} onChange={(v) => change({ spellcheck: v })} />
          </Row>
        </Section>
      )}
      {filesOn && (
        <Section page="desktop" id="files" intro={t('filesOpen.intro')}>
          <FilesOpenSettings />
        </Section>
      )}
    </>
  )
}

export function AdvancedPage() {
  const { t } = useTranslation('settings')
  return (
    <>
      <KeychainWarning />
      <Section page="advanced" id="live-updates">
        <LiveUpdates />
      </Section>
      <Section page="advanced" id="certificates" intro={t('advanced.certificatesIntro')}>
        <TrustedCertificates />
      </Section>
    </>
  )
}

/** Whether each server's push server (notify_push) keeps Hubbub up to date */
function LiveUpdates() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const connected = usePush((s) => s.connected)
  return (
    <Row title={t('advanced.liveUpdates.title')} sub={t('advanced.liveUpdates.sub')}>
      <span className="help" style={{ textAlign: 'right' }}>
        {order.map((id) => (
          <div key={id}>
            {order.length > 1
              ? t(
                  connected[id]
                    ? 'advanced.liveUpdates.serverConnected'
                    : 'advanced.liveUpdates.serverUnavailable',
                  {
                    server: accounts[id]?.info.label
                  }
                )
              : t(connected[id] ? 'advanced.liveUpdates.connected' : 'advanced.liveUpdates.unavailable')}
          </div>
        ))}
      </span>
    </Row>
  )
}

function TrustedCertificates() {
  const { t } = useTranslation(['settings', 'common'])
  const [list, setList] = useState<TrustedCertificate[]>([])
  useEffect(() => {
    void window.hubbub.certificates.list().then(setList)
  }, [])
  return (
    <>
      {!list.length && <p className="help">{t('advanced.certificatesNone')}</p>}
      {list.map((c) => (
        <Row
          key={c.host}
          title={c.host}
          sub={t('advanced.trustedOn', {
            date: new Date(c.trustedAt * 1000).toLocaleDateString(dateLocale())
          })}
        >
          <button
            className="btn btn-tertiary small"
            onClick={() => void window.hubbub.certificates.remove(c.host).then(setList)}
          >
            {t('common:actions.remove')}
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
  const { t } = useTranslation('settings')
  return (
    <Section page="about" id="version">
      <UpdateSection version={version} />
      <Row title={t('about.source.title')} sub={t('about.source.sub')}>
        <button
          className="btn btn-tertiary small"
          onClick={() => void window.hubbub.app.openExternal(REPO_URL)}
        >
          GitHub
        </button>
      </Row>
      <p className="help" style={{ fontSize: 12, marginTop: 12 }}>
        {t('about.independent')}
      </p>
    </Section>
  )
}

function UpdateSection({ version }: { version: string }) {
  const { t } = useTranslation('settings')
  const update = useApp((s) => s.update)
  const open = (url: string): void => void window.hubbub.app.openExternal(url)
  const whatsNew = (v: string): React.ReactNode => (
    <button className="btn-link" onClick={() => open(`${REPO_URL}/releases/tag/v${v}`)}>
      {t('about.update.whatsNew', { version: v })}
    </button>
  )

  let text: React.ReactNode = null
  let action: React.ReactNode = (
    <button className="btn btn-tertiary small" onClick={() => void window.hubbub.updates.check()}>
      {t('about.update.check')}
    </button>
  )
  switch (update.state) {
    case 'checking':
      text = t('about.update.checking')
      action = (
        <button className="btn btn-tertiary small" disabled>
          {t('about.update.checkingShort')}
        </button>
      )
      break
    case 'not-available':
      text = t('about.update.latest')
      break
    case 'available':
      if (update.downloadUrl) {
        text = (
          <>
            {t('about.update.available', { version: update.version })} {update.note}{' '}
            {whatsNew(update.version)}
          </>
        )
        action = (
          <button className="btn btn-primary small" onClick={() => open(update.downloadUrl!)}>
            {t('about.update.download')}
          </button>
        )
      } else {
        text = (
          <>
            {t('about.update.downloadingVersion', { version: update.version })} {whatsNew(update.version)}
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
          {t('about.update.ready', { version: update.version })} {update.note} {whatsNew(update.version)}
        </>
      )
      action = (
        <button className="btn btn-primary small" onClick={() => void window.hubbub.updates.install()}>
          {t('about.update.restart')}
        </button>
      )
      break
    case 'error':
      text = t('about.update.failed', { message: update.message })
      break
    case 'unsupported':
      text = update.reason
      action = null
      break
  }
  return (
    <>
      <Row title={t('about.name')} sub={t('about.version', { version })}>
        {action}
      </Row>
      {text && <div className="update-text">{text}</div>}
    </>
  )
}
