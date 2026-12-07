import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { KeyLookupResult } from '@shared/mail'
import { usePrefs } from '@renderer/store/prefs'
import { useMail } from '@renderer/store/mail'
import { Modal } from '../common/Modal'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

// Looking up people's public OpenPGP keys online (Settings → Mail: off, at their own domain (WKD), or
// also on key servers). What's found is only shown: you check the fingerprint and keep it, or not. Only the
// address is sent when asking.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const fp = (s: string): string => s.replace(/(.{4})/g, '$1 ').trim()
const day = (ms: number | null): string =>
  ms ? new Date(ms).toLocaleDateString(dateLocale(), { dateStyle: 'medium' }) : t('mail:keyLookup.never')

/** Where keys are looked for, as chosen in Settings → Mail */
export function lookupSources(): string[] {
  const p = usePrefs.getState()
  if (p.mailKeyLookup === 'off') return []
  if (p.mailKeyLookup === 'wkd') return ['wkd']
  return ['wkd', 'https://keys.openpgp.org', ...p.mailKeyServers]
}

/** Looks for keys of these addresses and shows what's found, to keep or not */
export function KeyLookupResults({ emails, onKept }: { emails: string[]; onKept?: () => void }) {
  const { t } = useTranslation(['mail', 'common'])
  const [results, setResults] = useState<Record<string, KeyLookupResult | { error: string } | null>>({})
  const [kept, setKept] = useState<string[]>([])
  const key = emails.join(',')

  useEffect(() => {
    let current = true
    const sources = lookupSources()
    setResults(Object.fromEntries(emails.map((e) => [e, null])))
    for (const email of emails)
      window.hubbub.mailKeys.lookup(email, sources).then(
        (r) => current && setResults((x) => ({ ...x, [email]: r })),
        (err) => current && setResults((x) => ({ ...x, [email]: { error: errorText(err) } }))
      )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!lookupSources().length) return <p className="imap-note">{t('keyLookup.off')}</p>
  return (
    <div className="key-lookup">
      {emails.map((email) => {
        const r = results[email]
        return (
          <div key={email} className="key-lookup-person">
            <div className="key-lookup-email">{email}</div>
            {r === null || r === undefined ? (
              <div className="spinner small" />
            ) : 'error' in r ? (
              <p className="imap-note error">{r.error}</p>
            ) : !r.found.length ? (
              <p className="imap-note">
                {r.errors.length
                  ? t('keyLookup.noneFoundBecause', { errors: r.errors.join('; ') })
                  : t('keyLookup.noneFound')}
              </p>
            ) : (
              r.found.map((k) => (
                <div key={k.fingerprint} className="mail-key">
                  <div className="mail-key-title">
                    <KeyRound size={15} /> <b>{t('keyLookup.openpgpKey')}</b>
                    <span className="mail-key-chip">{t('keyLookup.from', { source: k.source })}</span>
                  </div>
                  <div className="mail-key-sub">
                    {k.name && `${k.name} · `}
                    {k.emails.join(', ')}
                    <br />
                    {t('keyLookup.dates', { created: day(k.created), expires: day(k.expires) })}
                    <br />
                    {t('keyLookup.fingerprint', { fingerprint: fp(k.fingerprint) })}
                  </div>
                  <div className="mail-key-actions">
                    {kept.includes(k.fingerprint) ? (
                      <span className="imap-status ok">{t('keyLookup.kept')}</span>
                    ) : (
                      <button
                        className="btn btn-primary small"
                        onClick={() =>
                          void window.hubbub.mailKeys.keepFound(k.armored, email).then(() => {
                            setKept((x) => [...x, k.fingerprint])
                            onKept?.()
                          })
                        }
                      >
                        {t('keyLookup.keep')}
                      </button>
                    )}
                    <span className="mail-key-ask">{t('keyLookup.checkFingerprint')}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The dialog Mail opens before sending, for recipients without a key */
export function KeyLookupDialog() {
  const { t } = useTranslation(['mail', 'common'])
  const lookup = useMail((s) => s.lookup)
  if (!lookup) return null
  const close = (): void => useMail.setState((s) => void (s.lookup = null))
  return (
    <Modal
      title={t('keyLookup.dialogTitle')}
      onClose={close}
      footer={
        <button className="btn btn-primary" onClick={close}>
          {t('common:actions.done')}
        </button>
      }
    >
      <p className="modal-text">{t('keyLookup.dialogText')}</p>
      <KeyLookupResults emails={lookup.emails} />
    </Modal>
  )
}
