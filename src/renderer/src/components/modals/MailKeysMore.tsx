import { useCallback, useEffect, useRef, useState } from 'react'
import { Cloud, Lock, Plus, Trash2, Upload, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailKeyView } from '@shared/mail'
import { serverCopy, type ServerCopy } from '@renderer/lib/smime-server'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { hasMail } from '@renderer/sync/features'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { forgetMail } from '@renderer/sync/mail'
import { withPassphrases } from '@renderer/sync/passphrase'
import { KeyLookupResults } from '../mail/KeyLookup'
import { Toggle } from '../common/Modal'
import { dateLocale } from '@renderer/lib/locale'
import { BetaBadge } from '@renderer/components/common/BetaBadge'

// More of Settings → Mail → Signing and encryption: what new messages do by default, passphrases, looking
// up other people's keys online, and S/MIME done by Nextcloud Mail on the server.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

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

/** New messages, passphrases: the settings above the keys */
export function SecurityOptions({ onForgot }: { onForgot: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const auto = usePrefs((s) => s.mailSecurityAuto)
  const keep = usePrefs((s) => s.mailKeepPassphrase)
  const [forgot, setForgot] = useState(false)
  return (
    <>
      <Row title={t('mailKeysMore.newMessages.title')} sub={t('mailKeysMore.newMessages.sub')}>
        <select
          className="setting-select"
          value={auto}
          onChange={(e) => usePrefs.getState().set({ mailSecurityAuto: e.target.value as typeof auto })}
        >
          <option value="none">{t('mailKeysMore.newMessages.none')}</option>
          <option value="sign">{t('mailKeysMore.newMessages.sign')}</option>
          <option value="sign-encrypt">{t('mailKeysMore.newMessages.signEncrypt')}</option>
        </select>
      </Row>
      <Row title={t('mailKeysMore.keepPassphrase.title')} sub={t('mailKeysMore.keepPassphrase.sub')}>
        <Toggle on={keep} onChange={(v) => usePrefs.getState().set({ mailKeepPassphrase: v })} />
      </Row>
      <Row title={t('mailKeysMore.passphrasesGiven.title')} sub={t('mailKeysMore.passphrasesGiven.sub')}>
        <button
          className="btn btn-tertiary"
          onClick={() =>
            void window.hubbub.mailKeys.forgetPassphrases().then(() => {
              onForgot()
              setForgot(true)
              setTimeout(() => setForgot(false), 3000)
            })
          }
        >
          {forgot
            ? t('mailKeysMore.passphrasesGiven.forgotten')
            : t('mailKeysMore.passphrasesGiven.forgetNow')}
        </button>
      </Row>
    </>
  )
}

/** A private key's passphrase: kept (asked for when used), or not (unlocked under the keychain) */
export function KeyProtection({ k, onChanged }: { k: MailKeyView; onChanged: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const [open, setOpen] = useState(false)
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  if (!k.hasPrivate) return null
  const keep = !k.protected
  const save = async (): Promise<void> => {
    if (keep && pass !== again) return setError(t('mailKeysMore.protection.mismatch'))
    try {
      await window.hubbub.mailKeys.setProtection(k.id, pass, keep)
      setOpen(false)
      setPass('')
      setAgain('')
      onChanged()
    } catch (err) {
      setError(errorText(err))
    }
  }
  if (!open)
    return (
      <button className="link-btn" onClick={() => setOpen(true)}>
        <Lock size={12} />{' '}
        {k.protected ? t('mailKeysMore.protection.stopAskingMenu') : t('mailKeysMore.protection.askWhenUsed')}
      </button>
    )
  return (
    <div className="mail-key-protect">
      <input
        className="input"
        type="password"
        autoFocus
        placeholder={
          keep ? t('mailKeysMore.protection.newPassphrase') : t('mailKeysMore.protection.itsPassphrase')
        }
        value={pass}
        onChange={(e) => {
          setPass(e.target.value)
          setError('')
        }}
      />
      {keep && (
        <input
          className="input"
          type="password"
          placeholder={t('mailKeysMore.protection.again')}
          value={again}
          onChange={(e) => {
            setAgain(e.target.value)
            setError('')
          }}
        />
      )}
      <button className="btn btn-primary small" disabled={!pass} onClick={() => void save()}>
        {keep ? t('mailKeysMore.protection.protect') : t('mailKeysMore.protection.stopAsking')}
      </button>
      <button className="btn btn-tertiary small" onClick={() => setOpen(false)}>
        {t('common:actions.cancel')}
      </button>
      {error && <span className="imap-note error">{error}</span>}
    </div>
  )
}

/** Looking up other people's keys online: off, WKD, or also key servers (keys.openpgp.org and your own) */
export function LookupSettings() {
  const { t } = useTranslation(['settings', 'common'])
  const mode = usePrefs((s) => s.mailKeyLookup)
  const servers = usePrefs((s) => s.mailKeyServers)
  const [server, setServer] = useState('')
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const add = (): void => {
    const v = server.trim().replace(/\/+$/, '')
    try {
      const u = new URL(v)
      if (u.protocol !== 'https:' && u.protocol !== 'hkps:') throw new Error()
      if (servers.includes(v)) return setServer('')
      usePrefs.getState().set({ mailKeyServers: [...servers, v] })
      setServer('')
      setError('')
    } catch {
      setError(t('mailKeysMore.lookup.badServer'))
    }
  }
  return (
    <>
      <Row title={t('mailKeysMore.lookup.title')} sub={t('mailKeysMore.lookup.sub')}>
        <select
          className="setting-select"
          value={mode}
          onChange={(e) => usePrefs.getState().set({ mailKeyLookup: e.target.value as typeof mode })}
        >
          <option value="off">{t('mailKeysMore.lookup.off')}</option>
          <option value="wkd">{t('mailKeysMore.lookup.wkd')}</option>
          <option value="all">{t('mailKeysMore.lookup.all')}</option>
        </select>
      </Row>
      {mode === 'all' && (
        <div className="mail-key-servers">
          <div className="shortcut-row">
            <span className="shortcut-row-name">keys.openpgp.org</span>
            <span className="imap-note">{t('mailKeysMore.lookup.builtIn')}</span>
          </div>
          {servers.map((s) => (
            <div key={s} className="shortcut-row">
              <span className="shortcut-row-name">{s}</span>
              <button
                className="link-btn danger"
                onClick={() => usePrefs.getState().set({ mailKeyServers: servers.filter((x) => x !== s) })}
              >
                <X size={12} /> {t('common:actions.remove')}
              </button>
            </div>
          ))}
          <div className="mail-key-password">
            <input
              className="input"
              placeholder={t('mailKeysMore.lookup.serverPlaceholder')}
              value={server}
              onChange={(e) => {
                setServer(e.target.value)
                setError('')
              }}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
            <button className="btn btn-tertiary small" disabled={!server.trim()} onClick={add}>
              <Plus size={13} /> {t('common:actions.add')}
            </button>
          </div>
          {error && <p className="imap-note error">{error}</p>}
        </div>
      )}
      {mode !== 'off' && (
        <div className="mail-key-lookup">
          <form
            className="mail-key-password"
            onSubmit={(e) => {
              e.preventDefault()
              if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) setAsking(email.trim().toLowerCase())
            }}
          >
            <input
              className="input"
              placeholder={t('mailKeysMore.lookup.emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="btn btn-tertiary small" disabled={!email.trim()}>
              {t('mailKeysMore.lookup.lookUp')}
            </button>
          </form>
          {asking && <KeyLookupResults key={asking} emails={[asking]} />}
        </div>
      )}
    </>
  )
}

interface NcCertificate {
  id: number
  emailAddress: string
  hasKey: boolean
  info?: { commonName?: string; notAfter?: number; purposes?: { sign?: boolean; encrypt?: boolean } }
}

interface NcIdentity {
  account: number
  /** The alias's id, or none for the account's own address */
  alias?: number
  aliasName?: string
  email: string
  certificate: number | null
}

const MAIL = '/index.php/apps/mail/api'

async function nc<T>(
  accountId: string,
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const res = await window.hubbub.ocs<T>({
    accountId,
    method,
    path: `${MAIL}${path}`,
    ...(body ? { body } : {})
  })
  if (!res.ok)
    throw new Error((res.data as { message?: string } | null)?.message || res.error || `HTTP ${res.status}`)
  return res.data as T
}

const SMIME_CHANGED = 'hubbub:nc-smime-changed'
type SmimeChange = { server: string; from: 'list' | 'key' }
/** Tells the certificate list and the key rows that a server's certificates changed */
const smimeChanged = (server: string, from: SmimeChange['from']): void =>
  void window.dispatchEvent(new CustomEvent<SmimeChange>(SMIME_CHANGED, { detail: { server, from } }))

async function ncCertificates(accountId: string): Promise<NcCertificate[]> {
  const list = await nc<{ data?: NcCertificate[] } | NcCertificate[]>(accountId, 'GET', '/smime/certificates')
  return Array.isArray(list) ? list : (list.data ?? [])
}

/** The addresses of a server's Nextcloud Mail accounts (theirs and their aliases), with the certificate each signs with */
async function ncIdentities(accountId: string): Promise<NcIdentity[]> {
  const accounts = await nc<
    {
      id: number
      emailAddress: string
      smimeCertificateId?: number | null
      aliases?: { id: number; alias: string; name?: string | null; smimeCertificateId?: number | null }[]
    }[]
  >(accountId, 'GET', '/accounts')
  return accounts.flatMap((a) => [
    { account: a.id, email: a.emailAddress, certificate: a.smimeCertificateId ?? null },
    ...(a.aliases ?? []).map((al) => ({
      account: a.id,
      alias: al.id,
      aliasName: al.name ?? '',
      email: al.alias,
      certificate: al.smimeCertificateId ?? null
    }))
  ])
}

async function assignCertificate(
  accountId: string,
  who: NcIdentity,
  certificate: number | null
): Promise<void> {
  if (who.alias === undefined)
    await nc(accountId, 'PUT', `/accounts/${who.account}/smime-certificate`, {
      smimeCertificateId: certificate
    })
  else
    await nc(accountId, 'PUT', `/accounts/${who.account}/aliases/${who.alias}`, {
      alias: who.email,
      aliasName: who.aliasName ?? '',
      smimeCertificateId: certificate
    })
}

/** The servers whose mail goes through Nextcloud Mail */
export function useNcServers(): { id: string; label: string }[] {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const [list, setList] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    let current = true
    void Promise.all(
      order.map(async (id) =>
        sourceOf(id) === 'nextcloud' && (await hasMail(id).catch(() => false)) ? id : null
      )
    ).then((ids) => {
      if (current)
        setList(
          ids.filter((x): x is string => !!x).map((id) => ({ id, label: accounts[id]?.info.label ?? id }))
        )
    })
    return () => {
      current = false
    }
  }, [order, accounts])
  return list
}

/**
 * For a server's Nextcloud Mail accounts: whether S/MIME is done here (the keys on this computer) or by
 * Nextcloud Mail (the keys on the server, so webmail can read encrypted mail too); and, on the server, its
 * certificates: added from files or from here, given to your addresses, removed
 */
export function NcSmime({ accountId, label, many }: { accountId: string; label: string; many: boolean }) {
  const { t } = useTranslation(['settings', 'common'])
  const where = usePrefs((s) => s.mailSmimeWhere[accountId] ?? 'local')
  const [certs, setCerts] = useState<NcCertificate[] | null>(null)
  const [ids, setIds] = useState<NcIdentity[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const reload = useCallback(async () => {
    try {
      const list = await ncCertificates(accountId)
      setCerts(list)
      setIds(await ncIdentities(accountId))
    } catch (err) {
      setError(errorText(err))
    }
  }, [accountId])

  useEffect(() => {
    if (where === 'server') void reload()
  }, [where, reload])
  // A certificate copied or replaced from the key list
  useEffect(() => {
    const on = (e: Event): void => {
      const d = (e as CustomEvent<SmimeChange>).detail
      if (d.server === accountId && d.from === 'key' && where === 'server') void reload()
    }
    window.addEventListener(SMIME_CHANGED, on)
    return () => window.removeEventListener(SMIME_CHANGED, on)
  }, [accountId, where, reload])

  const setWhere = (v: 'local' | 'server'): void => {
    const prefs = usePrefs.getState()
    prefs.set({ mailSmimeWhere: { ...prefs.mailSmimeWhere, [accountId]: v } })
    // Messages read before are read again the new way
    forgetMail(accountId)
  }

  const assign = async (who: NcIdentity, certificate: number | null): Promise<void> => {
    try {
      await assignCertificate(accountId, who, certificate)
      forgetMail(accountId)
      await reload()
    } catch (err) {
      setError(errorText(err))
    }
  }

  const upload = async (fs: File[], pw?: string): Promise<void> => {
    setError('')
    setNotice('')
    const data = await Promise.all(
      fs.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))
    )
    const r = await window.hubbub.mailKeys.uploadToNextcloud(accountId, {
      files: data,
      ...(pw ? { password: pw } : {})
    })
    setNeedsPassword(r.needsPassword)
    if (r.uploaded.length) {
      setNotice(t('mailKeysMore.smime.added', { list: r.uploaded.map((u) => u.email).join(', ') }))
      setFiles([])
      setPassword('')
      smimeChanged(accountId, 'list')
      await reload()
    }
    if (r.errors.length && !r.needsPassword) setError(r.errors.join(' · '))
  }

  return (
    <div className="mail-key-identity nc-smime">
      <Row
        title={many ? t('mailKeysMore.smime.titleOn', { server: label }) : t('mailKeysMore.smime.title')}
        sub={where === 'server' ? t('mailKeysMore.smime.subServer') : t('mailKeysMore.smime.subLocal')}
      >
        <select
          className="setting-select"
          value={where}
          onChange={(e) => setWhere(e.target.value as 'local' | 'server')}
        >
          <option value="local">{t('mailKeysMore.smime.local')}</option>
          <option value="server">{t('mailKeysMore.smime.server')}</option>
        </select>
        {where === 'server' && <BetaBadge />}
      </Row>
      {(where === 'server' || (certs?.length ?? 0) > 0) && (
        <>
          <div className="sr-sub">{t('mailKeysMore.smime.certificates')}</div>
          {certs === null ? (
            <div className="spinner small" />
          ) : !certs.length ? (
            <p className="imap-note">{t('mailKeys.noneYet')}</p>
          ) : (
            certs.map((c) => (
              <div key={c.id} className="shortcut-row">
                <Cloud size={14} />
                <span className="shortcut-row-name">
                  {c.info?.commonName ? `${c.info.commonName} · ` : ''}
                  {c.emailAddress}
                  {` · ${c.hasKey ? t('mailKeysMore.smime.withKey') : t('mailKeysMore.smime.certOnly')}`}
                  {c.info?.notAfter
                    ? ` · ${t('mailKeysMore.smime.until', {
                        date: new Date(c.info.notAfter * 1000).toLocaleDateString(dateLocale())
                      })}`
                    : ''}
                </span>
                <button
                  className="link-btn danger"
                  onClick={() =>
                    void nc(accountId, 'DELETE', `/smime/certificates/${c.id}`).then(
                      () => {
                        smimeChanged(accountId, 'list')
                        return reload()
                      },
                      (err) => setError(errorText(err))
                    )
                  }
                >
                  <Trash2 size={12} /> {t('common:actions.remove')}
                </button>
              </div>
            ))
          )}
          {ids.length > 0 && !!certs?.length && (
            <div className="nc-smime-assign">
              {ids.map((who) => (
                <label key={`${who.account}/${who.alias ?? ''}`} className="mail-key-defaults">
                  <span>{t('mailKeysMore.smime.signsWith', { email: who.email })}</span>
                  <select
                    className="setting-select"
                    value={who.certificate ?? ''}
                    onChange={(e) => void assign(who, e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">{t('mailKeysMore.smime.noCertificate')}</option>
                    {certs
                      .filter((c) => c.hasKey && c.emailAddress.toLowerCase() === who.email.toLowerCase())
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.info?.commonName || c.emailAddress} (#{c.id})
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div className="mail-key-actions">
            <button className="btn btn-tertiary small" onClick={() => input.current?.click()}>
              <Upload size={13} /> {t('mailKeysMore.smime.add')}
            </button>
            <input
              ref={input}
              type="file"
              multiple
              accept=".p12,.pfx,.pem,.crt,.cer,.der,.key"
              hidden
              onChange={(e) => {
                const fs = Array.from(e.target.files ?? [])
                e.target.value = ''
                setFiles(fs)
                void upload(fs)
              }}
            />
          </div>
          {needsPassword && (
            <form
              className="mail-key-password"
              onSubmit={(e) => {
                e.preventDefault()
                void upload(files, password)
              }}
            >
              <input
                className="input"
                type="password"
                autoFocus
                placeholder={t('mailKeysMore.smime.passwordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button className="btn btn-primary small" disabled={!password}>
                {t('mailKeys.unlockAdd')}
              </button>
            </form>
          )}
        </>
      )}
      {notice && <p className="imap-status ok">{notice}</p>}
      {error && <p className="imap-note error">{error}</p>}
    </div>
  )
}

/** Copies one of your S/MIME certificates here (with its private key) into a server's Nextcloud Mail */
export function CopyToServer({ k, servers }: { k: MailKeyView; servers: { id: string; label: string }[] }) {
  if (k.kind !== 'smime' || !k.hasPrivate || !servers.length) return null
  return (
    <>
      {servers.map((s) => (
        <ServerCopyButton key={s.id} k={k} server={s} many={servers.length > 1} />
      ))}
    </>
  )
}

/**
 * One server: "On the server" when it has this certificate already, "Replace on the server" when it has an
 * older one for the address (the new one takes over its addresses, then the old one goes), else "Copy".
 */
function ServerCopyButton({
  k,
  server,
  many
}: {
  k: MailKeyView
  server: { id: string; label: string }
  many: boolean
}) {
  const { t } = useTranslation(['settings', 'common'])
  const [state, setState] = useState<ServerCopy | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const where = many ? ` (${server.label})` : ''

  const check = useCallback(async () => {
    try {
      setState(serverCopy(k, await ncCertificates(server.id)))
    } catch {
      setState({ state: 'none' })
    }
  }, [k, server.id])
  useEffect(() => {
    void check()
    // Another certificate copied or replaced on this server changes what's there
    const on = (e: Event): void => {
      if ((e as CustomEvent<SmimeChange>).detail.server === server.id) void check()
    }
    window.addEventListener(SMIME_CHANGED, on)
    return () => window.removeEventListener(SMIME_CHANGED, on)
  }, [check, server.id])

  const copy = async (): Promise<void> => {
    setBusy(true)
    setNote('')
    try {
      const r = await withPassphrases(() =>
        window.hubbub.mailKeys.uploadToNextcloud(server.id, { keyId: k.id })
      )
      if (r.errors.length) throw new Error(r.errors[0])
      const added = r.uploaded[0]?.id
      if (state?.state === 'older' && added != null) {
        // The addresses that signed with an older one sign with this one, then the older ones go
        const old = new Set(state.ids)
        for (const who of await ncIdentities(server.id))
          if (who.certificate != null && old.has(who.certificate))
            await assignCertificate(server.id, who, added)
        for (const id of state.ids) await nc(server.id, 'DELETE', `/smime/certificates/${id}`)
        forgetMail(server.id)
        setNote(t('mailKeysMore.copy.replaced', { server: server.label }))
      } else setNote(t('mailKeysMore.copy.copied', { server: server.label }))
      smimeChanged(server.id, 'key')
      await check()
    } catch (err) {
      setNote(errorText(err))
    }
    setSure(false)
    setBusy(false)
  }

  if (!state) return null
  if (state.state === 'there')
    return (
      <span className="mail-key-ask" title={t('mailKeysMore.copy.hasIt', { server: server.label })}>
        <Cloud size={12} /> {t('mailKeysMore.copy.onServer')}
        {where}
        {note && ` · ${note}`}
      </span>
    )
  if (state.state === 'older' && sure)
    return (
      <span className="mail-key-ask">
        {t('mailKeysMore.copy.replaceAsk', { where })}{' '}
        <button className="link-btn" disabled={busy} onClick={() => void copy()}>
          {t('mailKeysMore.copy.replace')}
        </button>{' '}
        <button className="link-btn" disabled={busy} onClick={() => setSure(false)}>
          {t('common:actions.cancel')}
        </button>
      </span>
    )
  return (
    <>
      <button
        className="link-btn"
        disabled={busy}
        onClick={() => (state.state === 'older' ? setSure(true) : void copy())}
      >
        <Cloud size={12} />{' '}
        {state.state === 'older' ? t('mailKeysMore.copy.replaceOnServer') : t('mailKeysMore.copy.copyTo')}
        {where}
      </button>
      {note && <span className="mail-key-ask">{note}</span>}
    </>
  )
}
