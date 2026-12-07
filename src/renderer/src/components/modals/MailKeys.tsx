import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Download, FileKey, KeyRound, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { MailIdentity, MailKeyView, MailProtocol, SecurityRequest } from '@shared/mail'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf } from '@renderer/sync/mail'
import { hasMail } from '@renderer/sync/features'
import { Toggle } from '../common/Modal'
import {
  CopyToServer,
  KeyProtection,
  LookupSettings,
  NcSmime,
  SecurityOptions,
  useNcServers
} from './MailKeysMore'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

// Settings → Mail → Signing and encryption: your OpenPGP keys and S/MIME certificates (to sign your mail and
// read mail encrypted for you) and other people's (to encrypt to them and check their signatures). Files
// are dropped or chosen, any mix at once; what they are is read from their content, and a password is asked
// only when a file has one. Each of your addresses can sign and encrypt new messages by default.

const ACCEPT = '.asc,.gpg,.pgp,.key,.pub,.crt,.cer,.pem,.der,.p12,.pfx,.p7b,.p7c'

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const fp = (s: string): string => (s.length > 24 ? s.slice(-16) : s).replace(/(.{4})/g, '$1 ').trim()
const day = (ms: number | null): string =>
  ms ? new Date(ms).toLocaleDateString(dateLocale(), { dateStyle: 'medium' }) : t('settings:mailKeys.never')

/** Your addresses on every server with mail: the sender addresses keys can be for */
async function myIdentities(order: string[]): Promise<MailIdentity[]> {
  const out: MailIdentity[] = []
  for (const id of order) {
    if (!(await hasMail(id).catch(() => false))) continue
    try {
      for (const a of await backendOf(id).accounts()) out.push(...a.identities.filter((i) => i.email))
    } catch {
      // A server that can't be reached now adds none
    }
  }
  const seen = new Set<string>()
  return out.filter((i) => !seen.has(i.email.toLowerCase()) && !!seen.add(i.email.toLowerCase()))
}

function KeyRow({
  k,
  onRemoved,
  servers = []
}: {
  k: MailKeyView
  onRemoved: () => void
  servers?: { id: string; label: string }[]
}) {
  const { t } = useTranslation(['settings', 'common'])
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="mail-key">
      <div className="mail-key-title">
        {k.hasPrivate ? <KeyRound size={15} /> : <ShieldCheck size={15} />}
        <b>{t(`mailKeys.kind.${k.kind}`)}</b>
        <span className={`mail-key-chip ${k.status === 'valid' ? 'ok' : 'bad'}`}>
          {k.status === 'valid'
            ? t('mailKeys.status.valid')
            : k.status === 'expired'
              ? t('mailKeys.status.expired')
              : t('mailKeys.status.notYet')}
        </span>
        {k.hasPrivate && k.canSign && <span className="mail-key-chip">{t('mailKeys.chip.signs')}</span>}
        {k.canEncrypt && (
          <span className="mail-key-chip">
            {k.hasPrivate ? t('mailKeys.chip.decrypts') : t('mailKeys.chip.encrypts')}
          </span>
        )}
        {k.fromMessage && (
          <span className="mail-key-chip">
            {k.found ? t('mailKeys.chip.foundOnline') : t('mailKeys.chip.fromMessage')}
          </span>
        )}
        {k.protected && (
          <span className="mail-key-chip">
            {k.unlocked ? t('mailKeys.chip.passphraseGiven') : t('mailKeys.chip.asksPassphrase')}
          </span>
        )}
      </div>
      <div className="mail-key-sub">
        {k.name && `${k.name} · `}
        {k.emails.join(', ')}
        <br />
        {t('mailKeys.validRange', { from: day(k.notBefore), to: day(k.notAfter) })}
        {k.issuer ? ` · ${t('mailKeys.issuedBy', { issuer: k.issuer })}` : ''}
        {k.algorithm ? ` · ${k.algorithm}` : ''}
        <br />
        <span title={k.fingerprint}>{t('mailKeys.fingerprint', { fingerprint: fp(k.fingerprint) })}</span>
      </div>
      {k.limitations.map((l) => (
        <p key={l} className="imap-note error">
          {l}
        </p>
      ))}
      <div className="mail-key-actions">
        <button
          className="link-btn"
          onClick={() =>
            void window.hubbub.mailKeys.exportPublic(k.id).then(
              (path) => setError(t('mailKeys.savedIn', { file: path.split(/[\\/]/).pop() })),
              (err) => setError(errorText(err))
            )
          }
        >
          <Download size={12} />{' '}
          {k.kind === 'pgp' ? t('mailKeys.savePublicKey') : t('mailKeys.saveCertificate')}
        </button>
        <KeyProtection k={k} onChanged={onRemoved} />
        <CopyToServer k={k} servers={servers} />
        {sure ? (
          <>
            <span className="mail-key-ask">
              {k.hasPrivate ? t('mailKeys.removeAskPrivate') : t('mailKeys.removeAsk')}
            </span>
            <button
              className="link-btn danger"
              onClick={() => void window.hubbub.mailKeys.remove(k.id).then(onRemoved)}
            >
              {t('common:actions.remove')}
            </button>
            <button className="link-btn" onClick={() => setSure(false)}>
              {t('mailKeys.keep')}
            </button>
          </>
        ) : (
          <button className="link-btn danger" onClick={() => setSure(true)}>
            <Trash2 size={12} /> {t('common:actions.remove')}
          </button>
        )}
        {error && <span className="mail-key-ask">{error}</span>}
      </div>
    </div>
  )
}

export function MailKeys() {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const defaults = usePrefs((s) => s.mailSecurityDefaults)
  const [keys, setKeys] = useState<MailKeyView[] | null>(null)
  const [identities, setIdentities] = useState<MailIdentity[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [done, setDone] = useState('')
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const reload = useCallback(() => void window.hubbub.mailKeys.list().then(setKeys), [])
  const ncServers = useNcServers()
  useEffect(() => {
    reload()
    void myIdentities(order).then(setIdentities)
  }, [reload, order])

  const run = async (fs: File[], pw?: string): Promise<void> => {
    if (!fs.length) return
    setBusy(true)
    setProblems([])
    setDone('')
    try {
      const data = await Promise.all(
        fs.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))
      )
      const r = await window.hubbub.mailKeys.import(
        data,
        pw || undefined,
        identities.map((i) => i.email),
        usePrefs.getState().mailKeepPassphrase
      )
      setProblems(r.errors)
      setNeedsPassword(r.needsPassword)
      if (r.imported.length) {
        setDone(
          t('mailKeys.added', {
            count: r.imported.length,
            list: r.imported.map((i) => i.emails[0] ?? i.name).join(', ')
          })
        )
        reload()
      }
      if (!r.needsPassword) {
        setFiles(r.errors.length && !r.imported.length ? fs : [])
        setPassword('')
      } else setFiles(fs)
    } catch (err) {
      setProblems([errorText(err)])
    }
    setBusy(false)
  }
  const pick = (list: FileList | File[] | null): void => {
    const fs = Array.from(list ?? [])
    if (!fs.length) return
    setFiles(fs)
    setPassword('')
    setNeedsPassword(false)
    void run(fs)
  }
  const drop = (e: DragEvent): void => {
    e.preventDefault()
    setOver(false)
    pick(e.dataTransfer.files)
  }

  const setDefault = (email: string, patch: Partial<SecurityRequest>): void => {
    const prefs = usePrefs.getState()
    const key = email.toLowerCase()
    const current = prefs.mailSecurityDefaults[key] ?? { protocol: 'pgp', sign: false, encrypt: false }
    prefs.set({ mailSecurityDefaults: { ...prefs.mailSecurityDefaults, [key]: { ...current, ...patch } } })
  }

  const own = (keys ?? []).filter((k) => k.hasPrivate)
  const others = (keys ?? []).filter((k) => !k.hasPrivate)
  const mine = new Set(identities.map((i) => i.email.toLowerCase()))
  const hidden = own.filter((k) => !k.emails.some((e) => mine.has(e)))

  return (
    <div className="mail-keys">
      <p className="settings-intro">{t('mailKeys.intro')}</p>
      <SecurityOptions onForgot={reload} />
      {identities.map((i) => {
        const mineKeys = own.filter((k) => k.emails.includes(i.email.toLowerCase()))
        const d = defaults[i.email.toLowerCase()]
        const kinds = [...new Set(mineKeys.map((k) => k.kind))] as MailProtocol[]
        return (
          <div key={i.email} className="mail-key-identity">
            <div className="mail-key-identity-head">
              <b>{i.name || i.email}</b> <span className="mail-key-sub">&lt;{i.email}&gt;</span>
            </div>
            {mineKeys.length === 0 ? (
              <p className="imap-note">{t('mailKeys.noKey')}</p>
            ) : (
              mineKeys.map((k) => <KeyRow key={k.id} k={k} onRemoved={reload} servers={ncServers} />)
            )}
            {kinds.length > 0 && (
              <div className="mail-key-defaults">
                <span>{t('mailKeys.newMessages')}</span>
                {kinds.length > 1 && (
                  <select
                    className="setting-select"
                    value={d?.protocol ?? kinds[0]}
                    onChange={(e) => setDefault(i.email, { protocol: e.target.value as MailProtocol })}
                  >
                    <option value="pgp">OpenPGP</option>
                    <option value="smime">S/MIME</option>
                  </select>
                )}
                <label>
                  <Toggle
                    on={!!d?.sign}
                    onChange={(v) => setDefault(i.email, { sign: v, protocol: d?.protocol ?? kinds[0] })}
                  />{' '}
                  {t('mailKeys.sign')}
                </label>
                <label>
                  <Toggle
                    on={!!d?.encrypt}
                    onChange={(v) => setDefault(i.email, { encrypt: v, protocol: d?.protocol ?? kinds[0] })}
                  />{' '}
                  {t('mailKeys.encryptAll')}
                </label>
              </div>
            )}
          </div>
        )
      })}
      {hidden.length > 0 && <p className="imap-note">{t('mailKeys.hidden', { count: hidden.length })}</p>}

      <div
        className={`mail-key-drop${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
      >
        <Upload size={20} />
        <b>{busy ? t('mailKeys.reading') : t('mailKeys.drop')}</b>
        <span>{t('mailKeys.fileTypes')}</span>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {files.length > 0 && (
        <div className="mail-key-files">
          {files.map((f, i) => (
            <span key={i} className="mail-chip attachment">
              <FileKey size={12} /> <span className="mail-chip-name">{f.name}</span>
            </span>
          ))}
        </div>
      )}
      {needsPassword && (
        <form
          className="mail-key-password"
          onSubmit={(e) => {
            e.preventDefault()
            void run(files, password)
          }}
        >
          <input
            className="input"
            type="password"
            autoFocus
            placeholder={t('mailKeys.passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="btn btn-primary small" disabled={busy || !password}>
            {t('mailKeys.unlockAdd')}
          </button>
        </form>
      )}
      {done && <p className="imap-status ok">{done}</p>}
      {problems.map((p, i) => (
        <p key={i} className="imap-note error">
          {p}
        </p>
      ))}
      <details className="mail-key-help">
        <summary>{t('mailKeys.help.summary')}</summary>
        <ul>
          <li>
            <Trans t={t} i18nKey="mailKeys.help.smime" components={{ b: <b /> }} />
          </li>
          <li>
            <Trans
              t={t}
              i18nKey="mailKeys.help.pgp"
              values={{ setting: t('mailKeysMore.keepPassphrase.title') }}
              components={{ b: <b /> }}
            />
          </li>
          <li>
            <Trans t={t} i18nKey="mailKeys.help.private" components={{ b: <b /> }} />
          </li>
          <li>{t('mailKeys.help.rsa')}</li>
        </ul>
      </details>

      {ncServers.map((s) => (
        <NcSmime key={s.id} accountId={s.id} label={s.label} many={ncServers.length > 1} />
      ))}

      <div className="mail-key-others">
        <div className="sr-title">{t('mailKeys.others.title')}</div>
        <div className="sr-sub">{t('mailKeys.others.sub')}</div>
        {keys && !others.length && <p className="imap-note">{t('mailKeys.noneYet')}</p>}
        {others.map((k) => (
          <KeyRow key={k.id} k={k} onRemoved={reload} />
        ))}
        <LookupSettings />
      </div>
    </div>
  )
}

/** Settings → Desktop: Hubbub as the system's app for email links */
export function MailtoSetting() {
  const { t } = useTranslation(['settings', 'common'])
  const [state, setState] = useState<{ isDefault: boolean; possible: boolean } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.hubbub.mailtoHandler.get().then(setState)
  }, [])
  if (!state) return null
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{t('mailKeys.mailto.title')}</div>
        <div className="sr-sub">
          {state.possible
            ? state.isDefault
              ? t('mailKeys.mailto.on')
              : t('mailKeys.mailto.off')
            : t('mailKeys.mailto.devBuild')}
          {error && <span className="imap-note error"> {error}</span>}
        </div>
      </div>
      <Toggle
        on={state.isDefault}
        disabled={!state.possible}
        onChange={(v) =>
          void window.hubbub.mailtoHandler.set(v).then(
            (s) => {
              setState(s)
              setError(v && !s.isDefault ? t('mailKeys.mailto.refused') : '')
            },
            (err) => setError(errorText(err))
          )
        }
      />
    </div>
  )
}
