import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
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
import { MicrosoftSettings } from '../MicrosoftSettings'
import { KeychainWarning } from './KeychainWarning'
import { GoTo, Row, Section } from './ui'

// Settings → Accounts: everything you sign in to or connect, in one place. Your servers; per server the
// mail account Hubbub uses (Nextcloud Mail, or your own mail server over IMAP and SMTP), which Mail,
// invitations from mail, suggested contacts and mail rules all read; Microsoft accounts; calendars from
// elsewhere; and the addresses your calendar knows as yours.

export function AccountsPage() {
  return (
    <>
      <KeychainWarning />
      <Section page="accounts" id="servers">
        <Servers />
      </Section>
      <Section
        page="accounts"
        id="mail-accounts"
        intro="The mail account Hubbub uses for each server: Nextcloud Mail on your server, or your mail server itself (IMAP to read and SMTP to send). Mail, invitations from mail, suggested contacts and mail rules all use it, so it’s set up once, here."
      >
        <MailAccounts />
      </Section>
      <Section page="accounts" id="microsoft">
        <MicrosoftSettings />
      </Section>
      <Section
        page="accounts"
        id="other-calendars"
        intro="Your Google, iCloud or Outlook calendar beside your Nextcloud calendars, read by Hubbub on this computer: they never go through Nextcloud. Optionally, their busy time is copied into a Nextcloud calendar, without details."
      >
        <OtherCalendars />
      </Section>
      <Section
        page="accounts"
        id="addresses"
        intro="Invitations to these are yours, and you can edit the meetings you organize from them. Hubbub also counts your aliases in Nextcloud Mail, but Nextcloud only emails answers and meeting changes from your account’s addresses: add an alias to your account for that."
      >
        <MyAddresses />
      </Section>
    </>
  )
}

const STATUS = {
  online: 'Connected',
  connecting: 'Connecting…',
  offline: 'Can’t be reached',
  unauthorized: 'Needs you to sign in again'
} as const

/** The servers you're signed in to: open one's settings (name, colour, signing out), or add another */
function Servers() {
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
                {STATUS[a.status]}
              </div>
            </div>
            <button
              className="btn btn-tertiary small"
              onClick={() => setApp({ modal: { type: 'server-settings', accountId: id } })}
            >
              Change…
            </button>
          </div>
        )
      })}
      <button
        className="btn btn-tertiary small settings-add"
        onClick={() => setApp({ modal: { type: 'add-server' } })}
      >
        <Plus size={14} /> Add a server…
      </button>
    </>
  )
}

/** The mail account Hubbub reads (for Mail, invitations, suggested contacts and rules), per server */
function MailAccounts() {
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
        const label = order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''
        return (
          <div key={id} className="mail-server">
            <Row title={`Mail account${label}`} sub="Where Hubbub reads and sends your mail">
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
            {source === 'imap' && <ImapSettingsForm accountId={id} />}
            {source === 'nextcloud' && st?.available && <NextcloudMailNote accountId={id} />}
          </div>
        )
      })}
      <p className="help settings-see">
        Invitations, rules and suggested contacts from this mail are in{' '}
        <GoTo page="mail" section="invitations">
          Mail
        </GoTo>
        .
      </p>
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

const DEFAULT_PORT = { tls: 993, starttls: 143, none: 143 } as const
const SMTP_PORT = { tls: 465, starttls: 587, none: 25 } as const

/**
 * Your mail server: your address and name, the server Hubbub reads (IMAP) and the one it sends with (SMTP).
 * Settings can be found from the address. The passwords are kept in the system keychain. The folders looked
 * through for invitations are chosen in Mail → Invitations, and kept with these settings.
 */
function ImapSettingsForm({ accountId }: { accountId: string }) {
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

  const sending = !!smtp?.host.trim()
  const smtpPass = smtp?.ownPassword ? smtpPassword || undefined : pass

  const test = async (): Promise<boolean> => {
    setBusy('test')
    const r = await window.hubbub.imap.test(accountId, config, pass)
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
      text: 'Connected. Hubbub can read your mail; add the server for outgoing mail to send.'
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
      setStatus({ ok: true, text: 'Saved.' })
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
      <div className="imap-section-title">Incoming mail (IMAP)</div>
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
      </div>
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
      {(config.security === 'none' || (smtp?.security === 'none' && !!smtp.host)) && (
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
        For invitations and suggested contacts Hubbub only reads, so mails stay unread; in Mail, what you do
        (reading, moving, deleting, sending) happens on the server, as in any mail app. The passwords are kept
        in your system’s keychain.
      </p>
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
              {!mine.length && <div className="sr-sub">None yet.</div>}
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
