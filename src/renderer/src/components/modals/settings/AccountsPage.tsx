import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { SmtpSettings } from '@shared/mail'
import { sameImapServer, type ImapSettings } from '@shared/ipc'
import { setApp, useApp } from '@renderer/store/app'
import { useExternal } from '@renderer/store/external'
import { usePrefs } from '@renderer/store/prefs'
import { forgetMail } from '@renderer/sync/mail'
import { hasMail } from '@renderer/sync/features'
import { mailOnlyAddresses, reloadMyAddresses } from '@renderer/sync/calendar'
import {
  mailInvitationState,
  scanMail,
  setMailInvitationSource,
  type MailInvitationState
} from '@renderer/sync/mail-invitations'
import { AddAddress } from '../../calendar/AddAddress'
import { MailIdentities } from '../MailPreferences'
import { KeychainWarning } from './KeychainWarning'
import { NextcloudSignatures } from './NextcloudSignatures'
import { GoTo, Row, Section } from './ui'

// Settings → Accounts: everything you sign in to or connect, in one place. Your servers; per server the
// mail account Hubbub uses (Nextcloud Mail, or your own mail server over IMAP and SMTP), which Mail,
// invitations from mail, suggested contacts and mail rules all read; Microsoft accounts; calendars from
// elsewhere; and the addresses your calendar knows as yours.

export function AccountsPage() {
  const { t } = useTranslation('settings')
  return (
    <>
      <KeychainWarning />
      <Section page="accounts" id="servers">
        <Servers />
      </Section>
      <Section page="accounts" id="mail-accounts" intro={t('accounts.mail.intro')}>
        <MailAccounts />
      </Section>
      <Section page="accounts" id="other-calendars" intro={t('accounts.otherCalendars.intro')}>
        <OtherCalendars />
      </Section>
      <Section page="accounts" id="addresses" intro={t('accounts.addresses.intro')}>
        <MyAddresses />
      </Section>
    </>
  )
}

/** The servers you're signed in to: open one's settings (name, colour, signing out), or add another */
function Servers() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <>
      {order.map((id) => {
        const a = accounts[id]
        if (!a) return null
        return (
          <div key={id} className="setting-row settings-server">
            <span className="ms-account-dot" style={{ background: a.info.color }} />
            <div className="sr-label">
              <div className="sr-title">{a.info.label}</div>
              <div className="sr-sub">
                {a.info.serverUrl.replace(/^https?:\/\//, '')} · {a.user?.displayname ?? a.info.displayName} ·{' '}
                {t(`accounts.servers.status.${a.status}`)}
              </div>
            </div>
            <button
              className="btn btn-tertiary small"
              onClick={() => setApp({ modal: { type: 'server-settings', accountId: id } })}
            >
              {t('accounts.change')}
            </button>
          </div>
        )
      })}
      <button
        className="btn btn-tertiary small settings-add"
        onClick={() => setApp({ modal: { type: 'add-server' } })}
      >
        <Plus size={14} /> {t('accounts.servers.add')}
      </button>
    </>
  )
}

/** The mail account Hubbub reads (for Mail, invitations, suggested contacts and rules), per server */
function MailAccounts() {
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
            {source === 'nextcloud' && st?.available && <NextcloudSignatures accountId={id} />}
          </div>
        )
      })}
      <p className="help settings-see">
        <Trans
          t={t}
          i18nKey="accounts.mail.seeMail"
          components={{
            go: (
              <GoTo page="mail" section="invitations">
                {null}
              </GoTo>
            )
          }}
        />
      </p>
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
function ImapSettingsForm({ accountId }: { accountId: string }) {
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

/** Per server: calendars from elsewhere (a link, iCloud, CalDAV) shown in its calendar */
function OtherCalendars() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = useExternal((s) => s.sources)
  const status = useExternal((s) => s.status)
  const KIND = { link: t('accounts.otherCalendars.link'), icloud: 'iCloud', caldav: 'CalDAV' }
  return (
    <>
      {order.map((id) => {
        const mine = sources.filter((s) => s.accountId === id)
        return (
          <div key={id} className="setting-row other-calendars">
            <div className="sr-label">
              {order.length > 1 && <div className="sr-title">{accounts[id]?.info.label}</div>}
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
                      {s.busy
                        ? t('accounts.otherCalendars.whereBusy', { kind: KIND[s.kind], where: s.where })
                        : t('accounts.otherCalendars.where', { kind: KIND[s.kind], where: s.where })}
                    </span>
                    {(st?.error || st?.busy?.error) && (
                      <span className="other-calendar-error" title={st.error ?? st.busy?.error}>
                        {st.error
                          ? t('accounts.otherCalendars.checkFailed')
                          : t('accounts.otherCalendars.busyFailed')}
                      </span>
                    )}
                    <button
                      className="ev-btn light"
                      onClick={() =>
                        setApp({ modal: { type: 'calendar-source', accountId: id, sourceId: s.id } })
                      }
                    >
                      {t('accounts.change')}
                    </button>
                  </div>
                )
              })}
              {!mine.length && <div className="sr-sub">{t('accounts.otherCalendars.none')}</div>}
              <button
                className="ev-btn light other-calendar-add"
                onClick={() => setApp({ modal: { type: 'calendar-source', accountId: id } })}
              >
                {t('accounts.otherCalendars.add')}
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}

/** Per server: the addresses your calendar knows as yours, and adding one */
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
  const { t } = useTranslation(['settings', 'common'])
  const [list, setList] = useState<string[]>([])
  const [adding, setAdding] = useState('')
  const reload = (): void => void reloadMyAddresses(accountId).then(setList)
  useEffect(reload, [accountId])
  const mailOnly = mailOnlyAddresses(accountId)
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adding.trim())
  return (
    <div className="setting-row my-addresses">
      <div className="sr-label">
        {label && <div className="sr-title">{label}</div>}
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
                <span className="my-address-note">{t('accounts.addresses.alias')}</span>
                <AddAddress
                  accountId={accountId}
                  email={a}
                  label={t('accounts.addresses.addToAccount')}
                  onDone={reload}
                />
              </div>
            ))}
          </div>
        )}
        <div className="my-address-add">
          <input
            className="input"
            placeholder={t('accounts.addresses.placeholder')}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          />
          {valid && (
            <AddAddress
              accountId={accountId}
              email={adding.trim()}
              label={t('common:actions.add')}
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
