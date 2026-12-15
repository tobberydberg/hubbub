import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SmtpSettings } from '@shared/mail'
import { sameImapServer, type ImapSettings } from '@shared/ipc'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { forgetMail } from '@renderer/sync/mail'
import { hasMail } from '@renderer/sync/features'
import {
  mailInvitationState,
  scanMail,
  setMailInvitationSource,
  type MailInvitationState
} from '@renderer/sync/mail-invitations'
import { MailIdentities } from '../MailPreferences'
import { MailQuotas } from '../../mail/MailQuota'
import { Row } from './ui'

// Settings → Mail → Account: per server, the mail account Hubbub uses (Nextcloud Mail, or your own mail
// server over IMAP and SMTP), which Mail, invitations from mail, suggested contacts and mail rules all
// read; with your sender addresses and signatures (in Hubbub for a mail server, in Nextcloud Mail for it).

/** The mail account Hubbub reads (for Mail, invitations, suggested contacts and rules), per server */
export function MailAccounts() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = usePrefs((s) => s.mailInvitationSource)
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
        const title =
          order.length > 1
            ? t('accounts.mail.accountOn', { server: accounts[id]?.info.label })
            : t('accounts.mail.account')
        return (
          <div key={id} className="mail-server">
            <Row title={title} sub={t('accounts.mail.accountSub')}>
              <select
                className="setting-select"
                value={source}
                onChange={(e) => setMailInvitationSource(id, e.target.value as 'nextcloud' | 'imap')}
              >
                <option value="nextcloud" disabled={st?.available === false}>
                  {st?.available === false ? t('accounts.mail.nextcloudUnavailable') : 'Nextcloud Mail'}
                </option>
                <option value="imap">{t('accounts.mail.imap')}</option>
              </select>
            </Row>
            {source === 'nextcloud' && st?.available === false && (
              <p className="imap-note error">{st.reason}</p>
            )}
            {source === 'imap' && <ImapSettingsForm accountId={id} />}
            {source === 'nextcloud' && st?.available && <NextcloudMailNote accountId={id} />}
            <MailQuotas accountId={id} />
          </div>
        )
      })}
    </>
  )
}

/** Nextcloud Mail's accounts are set up in Nextcloud Mail; Hubbub uses them as they are */
function NextcloudMailNote({ accountId }: { accountId: string }) {
  const { t } = useTranslation('settings')
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  return (
    <p className="imap-note">
      {t('accounts.mail.nextcloudNote')}{' '}
      <button
        className="btn-link"
        onClick={() =>
          void window.hubbub.app.openNextcloud(accountId, `${server.replace(/\/+$/, '')}/apps/mail/`)
        }
      >
        {t('accounts.mail.nextcloudChange')}
      </button>
    </p>
  )
}

const DEFAULT_PORT = { tls: 993, starttls: 143, none: 143 } as const
const SMTP_PORT = { tls: 465, starttls: 587, none: 25 } as const

/**
 * Your mail server: your address and name, the server Hubbub reads (IMAP) and the one it sends with (SMTP).
 * Settings can be found from the address. The passwords are kept in the system keychain. The folders looked
 * through for invitations are chosen in Mail → Invitations, and kept with these settings.
 */
export function ImapSettingsForm({
  accountId,
  onSaved
}: {
  accountId: string
  /** Instead of what's done for a server's own mail server (an added account's, see MailAccountList) */
  onSaved?: (settings: ImapSettings) => void
}) {
  const { t } = useTranslation(['settings', 'common'])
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
      setStatus({ ok: false, text: t('accounts.imap.notFound') })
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
    setStatus({ ok: true, text: t('accounts.imap.found', { via: found.via }) })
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

  const sending = !!smtp?.host.trim()
  const smtpPass = smtp?.ownPassword ? smtpPassword || undefined : pass

  const test = async (): Promise<boolean> => {
    setBusy('test')
    const r = await window.hubbub.imap.test(accountId, config, pass)
    if (!r.ok) {
      setBusy(null)
      setStatus({ ok: false, text: r.error ?? t('accounts.imap.couldNotConnect') })
      return false
    }
    if (sending && smtp) {
      const sent = await window.hubbub.mail.testSmtp(accountId, smtp, smtpPass, config.username)
      setBusy(null)
      if (!sent.ok) {
        setStatus({
          ok: false,
          text: sent.error
            ? t('accounts.imap.sendingFails', { error: sent.error })
            : t('accounts.imap.sendingCannotConnect')
        })
        return false
      }
      setStatus({ ok: true, text: t('accounts.imap.connectedBoth') })
      return true
    }
    setBusy(null)
    setStatus({
      ok: true,
      text: t('accounts.imap.connectedRead')
    })
    return true
  }

  const save = async (): Promise<void> => {
    if (!(await test())) return
    setBusy('save')
    try {
      await window.hubbub.imap.set(
        accountId,
        sending ? config : { ...config, smtp: undefined },
        pass,
        smtp?.ownPassword && smtpPassword ? smtpPassword : undefined
      )
      setSaved(config)
      setPassword('')
      setSmtpPassword('')
      if (smtp?.ownPassword) setSmtpSaved(true)
      setDirty(false)
      setStatus({ ok: true, text: t('accounts.imap.saved') })
      if (onSaved) onSaved(config)
      else {
        forgetMail(accountId)
        void hasMail(accountId, true)
        void scanMail(accountId)
      }
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) })
    }
    setBusy(null)
  }

  return (
    <div className="imap-form">
      <div className="imap-grid">
        <label className="imap-wide">
          <span>{t('accounts.imap.name')}</span>
          <input
            className="input"
            placeholder={t('accounts.imap.namePlaceholder')}
            value={config.name ?? ''}
            onChange={(e) => change({ name: e.target.value })}
          />
        </label>
        <label className="imap-wide imap-email">
          <span>{t('accounts.imap.email')}</span>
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
              title={t('accounts.imap.findTitle')}
              onClick={() => void find()}
            >
              {busy === 'find' ? t('accounts.imap.finding') : t('accounts.imap.find')}
            </button>
          </span>
        </label>
      </div>
      <div className="imap-section-title">{t('accounts.imap.incoming')}</div>
      <div className="imap-grid">
        <label className="imap-host">
          <span>{t('accounts.imap.server')}</span>
          <input
            className="input"
            placeholder="imap.example.com"
            value={config.host}
            onChange={(e) => change({ host: e.target.value })}
          />
        </label>
        <label>
          <span>{t('accounts.imap.security')}</span>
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
            <option value="none">{t('accounts.imap.securityNone')}</option>
          </select>
        </label>
        <label>
          <span>{t('accounts.imap.port')}</span>
          <input
            className="input"
            type="number"
            value={config.port}
            onChange={(e) => change({ port: Number(e.target.value) })}
          />
        </label>
        <label className="imap-wide">
          <span>{t('accounts.imap.username')}</span>
          <input
            className="input"
            autoComplete="off"
            value={config.username}
            onChange={(e) => change({ username: e.target.value })}
          />
        </label>
        <label className="imap-wide">
          <span>{t('accounts.imap.password')}</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder={
              keepsPassword ? t('accounts.imap.passwordSaved') : saved ? t('accounts.imap.passwordAgain') : ''
            }
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setDirty(true)
              setStatus(null)
            }}
          />
        </label>
      </div>
      <div className="imap-section-title">{t('accounts.imap.outgoing')}</div>
      <div className="imap-grid">
        <label className="imap-host">
          <span>{t('accounts.imap.server')}</span>
          <input
            className="input"
            placeholder="smtp.example.com"
            value={smtp?.host ?? ''}
            onChange={(e) => changeSmtp({ host: e.target.value })}
          />
        </label>
        <label>
          <span>{t('accounts.imap.security')}</span>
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
            <option value="none">{t('accounts.imap.securityNone')}</option>
          </select>
        </label>
        <label>
          <span>{t('accounts.imap.port')}</span>
          <input
            className="input"
            type="number"
            value={smtp?.port ?? 587}
            onChange={(e) => changeSmtp({ port: Number(e.target.value) })}
          />
        </label>
        <label className="imap-wide">
          <span>{t('accounts.imap.username')}</span>
          <input
            className="input"
            autoComplete="off"
            placeholder={t('accounts.imap.usernameSame')}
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
          <span>{t('accounts.imap.ownPassword')}</span>
        </label>
        {smtp?.ownPassword && (
          <label className="imap-wide">
            <span>{t('accounts.imap.sendingPassword')}</span>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder={smtpSaved ? t('accounts.imap.passwordSaved') : ''}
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
          <span>{t('accounts.imap.saveSent')}</span>
        </label>
      </div>
      {(config.security === 'none' || (smtp?.security === 'none' && !!smtp.host)) && (
        <p className="imap-note error">{t('accounts.imap.unencrypted')}</p>
      )}
      <div className="imap-actions">
        <button className="btn btn-tertiary small" disabled={!ready || !!busy} onClick={() => void test()}>
          {busy === 'test' ? t('accounts.imap.testing') : t('accounts.imap.test')}
        </button>
        <button
          className="btn btn-primary small"
          disabled={!ready || !!busy || (!dirty && keepsPassword)}
          onClick={() => void save()}
        >
          {busy === 'save' ? t('common:status.saving') : t('common:actions.save')}
        </button>
        {status && <span className={`imap-status${status.ok ? ' ok' : ' error'}`}>{status.text}</span>}
      </div>
      <p className="imap-note">{t('accounts.imap.note')}</p>
      {saved && (
        <MailIdentities
          accountId={accountId}
          email={config.email || (config.username.includes('@') ? config.username : '')}
          name={config.name ?? ''}
        />
      )}
    </div>
  )
}
