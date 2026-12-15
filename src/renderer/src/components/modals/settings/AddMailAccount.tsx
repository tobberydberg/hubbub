import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, LogIn } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { ImapSettings } from '@shared/ipc'
import { t as tr } from '@renderer/i18n'
import type { MailDiscovery, SmtpSettings } from '@shared/mail'
import { newAddedId, type AddedMailKind } from '@renderer/lib/mail-added'
import {
  discoveredSettings,
  isMailAddress,
  MAIL_PRESETS,
  presetForAddress,
  presetSettings,
  serverText,
  signInRefused,
  type MailPresetId
} from '@renderer/lib/mail-presets'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { addAccount } from '@renderer/sync/mail-added'
import { mailInvitationState, setMailInvitationSource } from '@renderer/sync/mail-invitations'
import { msErrorText, setAccounts } from '@renderer/sync/microsoft'
import { Modal } from '../../common/Modal'
import { SettingsNavContext } from './ui'

// Settings → Mail → + Add mail account: what kind (Google, iCloud, Microsoft, Yahoo, Nextcloud Mail or any
// other address), then that kind's step. Google, iCloud and Yahoo take the address and an app password
// (their servers are known; a link opens the provider's page for app passwords in the browser); Other
// finds the servers from the address, as for a server's own mail server, and they can be changed;
// Microsoft starts the sign-in Hubbub has; Nextcloud Mail is a server's own mail, chosen per server. An
// account is connected to (reading and sending) before it's saved.

type Step = 'choose' | MailPresetId | 'microsoft' | 'nextcloud' | 'other'

const TILES: Exclude<Step, 'choose'>[] = ['google', 'icloud', 'microsoft', 'yahoo', 'nextcloud', 'other']

/** A kind's letter on its colour, as in the list of accounts */
export function KindBadge({ kind, big }: { kind: string; big?: boolean }) {
  const badge = { google: 'G', icloud: 'iC', yahoo: 'Y', microsoft: 'M', nextcloud: 'N' }[kind] ?? '@'
  return <span className={`mail-kind-badge kind-${kind}${big ? ' big' : ''}`}>{badge}</span>
}

export function AddMailAccount({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const [step, setStep] = useState<Step>('choose')
  const title = step === 'choose' ? t('mailAdd.title') : t(`mailAdd.tiles.${step}.name`, { defaultValue: '' })
  return (
    <Modal
      title={
        <span className="add-mail-title">
          {step !== 'choose' && (
            <button className="icon-btn" aria-label={t('mailAdd.back')} onClick={() => setStep('choose')}>
              <ArrowLeft size={18} />
            </button>
          )}
          {title}
        </span>
      }
      onClose={onClose}
    >
      {step === 'choose' && (
        <div className="add-mail-choose">
          <div className="add-mail-tiles">
            {TILES.map((s) => (
              <button key={s} className="add-mail-tile" onClick={() => setStep(s)}>
                <KindBadge kind={s} big />
                <span className="add-mail-tile-name">{t(`mailAdd.tiles.${s}.name`)}</span>
                <span className="add-mail-tile-sub">{t(`mailAdd.tiles.${s}.sub`)}</span>
              </button>
            ))}
          </div>
          <p className="imap-note">{t('mailAdd.footnote')}</p>
        </div>
      )}
      {(step === 'google' || step === 'icloud' || step === 'yahoo') && (
        <PresetStep key={step} preset={step} onDone={onClose} onOther={() => setStep('other')} />
      )}
      {step === 'other' && <OtherStep onDone={onClose} onPreset={(p) => setStep(p)} />}
      {step === 'microsoft' && <MicrosoftStep onDone={onClose} />}
      {step === 'nextcloud' && <NextcloudStep />}
    </Modal>
  )
}

/** The text of a step's field */
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="add-mail-field">
      <span>{label}</span>
      {children}
      {hint && <span className="add-mail-hint">{hint}</span>}
    </label>
  )
}

/**
 * Connects with the settings (reading, then sending) and, when both work, saves the account. Each user
 * name is tried in turn while the server refuses the sign-in (iCloud's address, then the part before @).
 * The error in words when it doesn't work.
 */
async function connectAndAdd(
  id: string,
  kind: AddedMailKind,
  tries: ImapSettings[],
  password: string
): Promise<string | null> {
  let error = ''
  for (const settings of tries) {
    const read = await window.hubbub.imap.test(id, settings, password).catch((err: unknown) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }))
    if (!read.ok) {
      error = read.error || tr('settings:accounts.imap.couldNotConnect')
      if (signInRefused(error)) continue
      return tr('settings:mailAdd.readingFails', { error })
    }
    if (settings.smtp) {
      const sent = await window.hubbub.mail
        .testSmtp(id, settings.smtp, password, settings.username)
        .catch((err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
      if (!sent.ok)
        return sent.error
          ? tr('settings:accounts.imap.sendingFails', { error: sent.error })
          : tr('settings:accounts.imap.sendingCannotConnect')
    }
    try {
      await addAccount(id, kind, settings, password)
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }
  return signInRefused(error) ? tr('settings:mailAdd.refused', { error: error.replace(/\.$/, '') }) : error
}

/** The address is added already */
const alreadyAdded = (email: string): boolean =>
  usePrefs.getState().mailAdded.some((a) => a.email.trim().toLowerCase() === email.trim().toLowerCase())

/** Google, iCloud or Yahoo: the address and an app password */
function PresetStep({
  preset,
  onDone,
  onOther
}: {
  preset: MailPresetId
  onDone: () => void
  onOther: () => void
}) {
  const { t } = useTranslation(['settings', 'common'])
  const p = MAIL_PRESETS[preset]
  const id = useMemo(() => newAddedId(), [])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Testing only: a local server instead of the provider's (a development build, see main/mail.ts)
  const [local, setLocal] = useState<Pick<MailDiscovery, 'imap' | 'smtp'> | null>(null)
  useEffect(() => {
    void window.hubbub.mail
      .presetServer()
      .then(setLocal)
      .catch(() => undefined)
  }, [])
  const ready = isMailAddress(email) && !!password && !busy

  const add = async (): Promise<void> => {
    if (alreadyAdded(email)) return setError(t('mailAdd.exists'))
    setBusy(true)
    setError(null)
    const tries = p.usernames(email.trim()).map((u) => presetSettings(p, email, name, u, local))
    const failed = await connectAndAdd(id, preset, tries, password)
    setBusy(false)
    if (failed) setError(failed)
    else onDone()
  }

  return (
    <form
      className="add-mail-step"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) void add()
      }}
    >
      <div className="add-mail-explain">
        <Trans t={t} i18nKey={`mailAdd.${preset}.explain`} components={{ b: <b /> }} />{' '}
        <button
          type="button"
          className="btn-link"
          onClick={() => void window.hubbub.app.openExternal(p.appPasswordUrl)}
        >
          {t(`mailAdd.${preset}.link`)}
        </button>
      </div>
      <Field label={t('mailAdd.email')}>
        <input
          className="input"
          type="email"
          autoFocus
          placeholder={t(`mailAdd.${preset}.placeholder`)}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value.trim())
            setError(null)
          }}
        />
      </Field>
      <Field
        label={t('mailAdd.appPassword')}
        hint={preset === 'icloud' ? t('mailAdd.icloud.username') : undefined}
      >
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
            setError(null)
          }}
        />
      </Field>
      <Field label={t('mailAdd.name')}>
        <input
          className="input"
          placeholder={t('accounts.imap.namePlaceholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {local?.imap && (
        <p className="imap-note">
          {t('mailAdd.testServer', { server: serverText(local.imap, t('mailAdd.unencrypted')) })}
        </p>
      )}
      {error && <p className="imap-note error">{error}</p>}
      <div className="add-mail-actions">
        <button type="button" className="btn-link" onClick={onOther}>
          {t('mailAdd.otherInstead')}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!ready}>
          {busy ? t('mailAdd.adding') : t('mailAdd.add')}
        </button>
      </div>
    </form>
  )
}

const DEFAULT_PORT = { tls: 993, starttls: 143, none: 143 } as const
const SMTP_PORT = { tls: 465, starttls: 587, none: 25 } as const

/** A server's name, security and port, and its user name */
function ServerFields({
  title,
  value,
  ports,
  usernameHint,
  onChange
}: {
  title: string
  value: { host: string; port: number; security: SmtpSettings['security']; username: string }
  ports: Record<SmtpSettings['security'], number>
  usernameHint?: string
  onChange: (
    patch: Partial<{ host: string; port: number; security: SmtpSettings['security']; username: string }>
  ) => void
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      <div className="imap-section-title">{title}</div>
      <div className="imap-grid">
        <label className="imap-host">
          <span>{t('accounts.imap.server')}</span>
          <input className="input" value={value.host} onChange={(e) => onChange({ host: e.target.value })} />
        </label>
        <label>
          <span>{t('accounts.imap.security')}</span>
          <select
            className="input"
            value={value.security}
            onChange={(e) => {
              const security = e.target.value as SmtpSettings['security']
              onChange({ security, port: ports[security] })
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
            value={value.port}
            onChange={(e) => onChange({ port: Number(e.target.value) })}
          />
        </label>
        <label className="imap-wide">
          <span>{t('accounts.imap.username')}</span>
          <input
            className="input"
            autoComplete="off"
            placeholder={usernameHint}
            value={value.username}
            onChange={(e) => onChange({ username: e.target.value })}
          />
        </label>
      </div>
    </>
  )
}

/** Any other address: its servers found (and changed if need be), and its password */
function OtherStep({ onDone, onPreset }: { onDone: () => void; onPreset: (p: MailPresetId) => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const id = useMemo(() => newAddedId(), [])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [settings, setSettings] = useState<ImapSettings | null>(null)
  const [looked, setLooked] = useState<{ email: string; found: boolean } | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'find' | 'add' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const domain = email.split('@')[1] ?? ''
  const provider = presetForAddress(email)

  const find = async (): Promise<ImapSettings | null> => {
    if (!isMailAddress(email)) return null
    if (looked?.email === email) return settings
    setBusy('find')
    setError(null)
    const found = await window.hubbub.mail.discover(email).catch(() => null)
    const next =
      (found && discoveredSettings(found, email, name)) ??
      ({
        host: '',
        port: 993,
        security: 'tls',
        username: email,
        folders: ['INBOX'],
        email,
        smtp: { host: '', port: 587, security: 'starttls', username: '', ownPassword: false }
      } satisfies ImapSettings)
    setSettings(next)
    setLooked({ email, found: !!found?.imap })
    // Nothing found: the fields to fill in
    if (!found?.imap) setEditing(true)
    setBusy(null)
    return next
  }

  const change = (patch: Partial<ImapSettings>): void => {
    setSettings((s) => (s ? { ...s, ...patch } : s))
    setError(null)
  }
  const changeSmtp = (patch: Partial<SmtpSettings>): void =>
    change({
      smtp: {
        host: '',
        port: 587,
        security: 'starttls',
        username: '',
        ownPassword: false,
        ...settings?.smtp,
        ...patch
      }
    })

  const add = async (): Promise<void> => {
    if (alreadyAdded(email)) return setError(t('mailAdd.exists'))
    const found = await find()
    if (!found) return
    if (!found.host.trim()) {
      setEditing(true)
      return setError(t('mailAdd.other.needServer'))
    }
    setBusy('add')
    setError(null)
    const ready: ImapSettings = {
      ...found,
      email: email.trim(),
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(found.smtp?.host.trim() ? {} : { smtp: undefined })
    }
    const failed = await connectAndAdd(id, 'other', [ready], password)
    setBusy(null)
    if (failed) setError(failed)
    else onDone()
  }

  const none = t('mailAdd.unencrypted')
  return (
    <form
      className="add-mail-step"
      onSubmit={(e) => {
        e.preventDefault()
        if (isMailAddress(email) && password && !busy) void add()
      }}
    >
      <Field label={t('mailAdd.email')}>
        <input
          className="input"
          type="email"
          autoFocus
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value.trim())
            setError(null)
          }}
          onBlur={() => void find()}
        />
      </Field>
      {provider && (
        <div className="add-mail-explain">
          {t('mailAdd.other.isPreset', { provider: t(`mailAdd.tiles.${provider}.name`) })}{' '}
          <button type="button" className="btn-link" onClick={() => onPreset(provider)}>
            {t('mailAdd.other.usePreset', { provider: t(`mailAdd.tiles.${provider}.name`) })}
          </button>
        </div>
      )}
      <Field label={t('mailAdd.password')}>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
            setError(null)
          }}
        />
      </Field>
      <Field label={t('mailAdd.name')}>
        <input
          className="input"
          placeholder={t('accounts.imap.namePlaceholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {busy === 'find' && <p className="imap-note">{t('mailAdd.other.finding')}</p>}
      {settings && looked && busy !== 'find' && (
        <div className={`add-mail-found${looked.found ? ' ok' : ''}`}>
          {looked.found ? (
            <>
              <span className="add-mail-found-head">
                <Check size={14} /> {t('mailAdd.other.found', { domain })}
              </span>
              <span className="add-mail-found-servers">
                {t('mailAdd.other.servers', {
                  imap: serverText(settings, none),
                  smtp: settings.smtp?.host ? serverText(settings.smtp, none) : t('mailAdd.other.noSmtp')
                })}
              </span>
            </>
          ) : (
            <span>{t('mailAdd.other.notFound', { domain })}</span>
          )}
        </div>
      )}
      {settings && !editing && (
        <button type="button" className="btn-link add-mail-change" onClick={() => setEditing(true)}>
          {t('mailAdd.other.change')}
        </button>
      )}
      {settings && editing && (
        <div className="imap-form add-mail-servers">
          <ServerFields
            title={t('accounts.imap.incoming')}
            value={settings}
            ports={DEFAULT_PORT}
            onChange={change}
          />
          <ServerFields
            title={t('accounts.imap.outgoing')}
            value={settings.smtp ?? { host: '', port: 587, security: 'starttls', username: '' }}
            ports={SMTP_PORT}
            usernameHint={t('accounts.imap.usernameSame')}
            onChange={changeSmtp}
          />
          {(settings.security === 'none' || (settings.smtp?.security === 'none' && !!settings.smtp.host)) && (
            <p className="imap-note error">{t('accounts.imap.unencrypted')}</p>
          )}
        </div>
      )}
      {error && <p className="imap-note error">{error}</p>}
      <div className="add-mail-actions">
        <span />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!isMailAddress(email) || !password || !!busy}
        >
          {busy === 'add' ? t('mailAdd.adding') : t('mailAdd.add')}
        </button>
      </div>
    </form>
  )
}

/** Microsoft: the sign-in Hubbub has, its mail shown with a server's */
function MicrosoftStep({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const registration = usePrefs((s) => s.msRegistration)
  const [builtIn, setBuiltIn] = useState('')
  const [serverId, setServerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.hubbub.microsoft
      .builtInClientId()
      .then(setBuiltIn)
      .catch(() => undefined)
  }, [])
  const clientId = registration.clientId || builtIn
  const server = serverId || order[0] || ''
  // To Settings → Microsoft, out of this dialog
  const nav = useContext(SettingsNavContext)
  const go = (section?: string): void => {
    onDone()
    nav('microsoft', section)
  }

  const signIn = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await window.hubbub.microsoft.signIn({
        clientId,
        tenant: registration.tenant || 'common',
        mode: 'integrated',
        serverId: server,
        parts: { mail: true, calendar: false, contacts: false }
      })
      if (!r.ok) {
        if (r.error !== 'cancelled') setError(r.error)
      } else {
        setAccounts(await window.hubbub.microsoft.list())
        onDone()
      }
    } catch (err) {
      setError(msErrorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="add-mail-step">
      <div className="add-mail-explain">{t('mailAdd.microsoft.explain')}</div>
      {order.length > 1 && (
        <Field label={t('mailAdd.microsoft.server')}>
          <select className="input" value={server} onChange={(e) => setServerId(e.target.value)}>
            {order.map((id) => (
              <option key={id} value={id}>
                {servers[id]?.info.label ?? id}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!clientId && (
        <p className="imap-note">
          {t('mailAdd.microsoft.needsRegistration')}{' '}
          <button className="btn-link" onClick={() => go('registration')}>
            {t('mailAdd.microsoft.settings')}
          </button>
        </p>
      )}
      {error && <p className="imap-note error">{error}</p>}
      <div className="add-mail-actions">
        <button className="btn-link" onClick={() => go()}>
          {t('mailAdd.microsoft.more')}
        </button>
        <span className="add-mail-buttons">
          {busy && (
            <button className="btn btn-tertiary" onClick={() => void window.hubbub.microsoft.cancelSignIn()}>
              {t('common:actions.cancel')}
            </button>
          )}
          <button
            className="btn btn-primary"
            disabled={busy || !server || !clientId}
            onClick={() => void signIn()}
          >
            <LogIn size={15} /> {busy ? t('microsoft.waiting') : t('mailAdd.microsoft.signIn')}
          </button>
        </span>
      </div>
    </div>
  )
}

/** Nextcloud Mail: a server's own mail, chosen per server; its accounts are Nextcloud Mail's */
function NextcloudStep() {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const sources = usePrefs((s) => s.mailInvitationSource)
  const [available, setAvailable] = useState<Record<string, boolean>>({})
  useEffect(() => {
    let alive = true
    for (const id of order)
      void mailInvitationState(id).then((st) => alive && setAvailable((a) => ({ ...a, [id]: st.available })))
    return () => {
      alive = false
    }
  }, [order])
  return (
    <div className="add-mail-step">
      <div className="add-mail-explain">{t('mailAdd.nextcloud.explain')}</div>
      {order.map((id) => {
        const label = servers[id]?.info.label ?? id
        const inUse = (sources[id] ?? 'nextcloud') === 'nextcloud'
        const url = `${(servers[id]?.info.serverUrl ?? '').replace(/\/+$/, '')}/apps/mail/`
        return (
          <div key={id} className="add-mail-server">
            <span className="add-mail-server-name">{label}</span>
            {inUse && available[id] !== false ? (
              <span className="imap-status ok">
                <Check size={14} /> {t('mailAdd.nextcloud.inUse')}
              </span>
            ) : available[id] === false ? (
              <span className="imap-note">{t('mailAdd.nextcloud.unavailable')}</span>
            ) : (
              <button
                className="btn btn-tertiary small"
                onClick={() => setMailInvitationSource(id, 'nextcloud')}
              >
                {t('mailAdd.nextcloud.use')}
              </button>
            )}
            {available[id] !== false && (
              <button className="btn-link" onClick={() => void window.hubbub.app.openNextcloud(id, url)}>
                {t('mailAdd.nextcloud.open')}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
