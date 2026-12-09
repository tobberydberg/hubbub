import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, X } from 'lucide-react'
import { ncSenderAddresses, saveNcSignature } from '@renderer/api/mail-signatures'
import {
  matchNcAddress,
  signatureForEditing,
  signatureHtml,
  type NcSenderAddress
} from '@renderer/lib/mail-signature'
import { useMail } from '@renderer/store/mail'
import { forgetMail } from '@renderer/sync/mail'

// Signatures in Nextcloud Mail, from Settings → Accounts. With Nextcloud Mail as the mail account, its
// sender addresses' signatures are changed here (Mail writes with them). With a mail server, a signature
// changed in Hubbub can be saved in Nextcloud Mail too, when Nextcloud Mail has that same address.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Nextcloud Mail's sender addresses on a server (null while asked, none without the app) */
export function useNcSenderAddresses(accountId: string): [NcSenderAddress[] | null, () => void] {
  const [list, setList] = useState<NcSenderAddress[] | null>(null)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    let live = true
    void ncSenderAddresses(accountId)
      .catch(() => [])
      .then((l) => live && setList(l))
    return () => {
      live = false
    }
  }, [accountId, asked])
  return [list, () => setAsked((n) => n + 1)]
}

/** Mail reads its accounts again, with the new signature */
function reloadMail(accountId: string): void {
  if (useMail.getState().accounts[accountId]) forgetMail(accountId)
}

/**
 * Saves a signature changed in Hubbub in Nextcloud Mail too, for the address there that is the same;
 * null when done, else why not
 */
export async function alsoInNextcloud(
  accountId: string,
  to: NcSenderAddress,
  signature: string | undefined
): Promise<string | null> {
  try {
    await saveNcSignature(accountId, to, signatureHtml(signature ?? ''))
    return null
  } catch (err) {
    return errorText(err)
  }
}

/** "Also save in Nextcloud Mail", for an address Nextcloud Mail has too */
export function AlsoInNextcloud({
  list,
  email,
  on,
  onChange
}: {
  list: NcSenderAddress[] | null
  email: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  const { t } = useTranslation('settings')
  const match = list ? matchNcAddress(list, email) : undefined
  if (!match) return null
  return (
    <label className="mail-identity-also" title={t('mailFb.signatures.alsoTitle', { email: match.email })}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>{t('mailFb.signatures.also')}</span>
    </label>
  )
}

/** Nextcloud Mail's sender addresses with their signatures, each changed here */
export function NextcloudSignatures({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['settings', 'common'])
  const [list, reload] = useNcSenderAddresses(accountId)
  const [editing, setEditing] = useState<{ at: NcSenderAddress; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    setEditing(null)
    setStatus(null)
  }, [accountId])

  if (!list?.length) return null
  const key = (a: NcSenderAddress): string => `${a.account}/${a.aliasId ?? ''}`
  const save = async (): Promise<void> => {
    if (!editing) return
    setBusy(true)
    try {
      await saveNcSignature(accountId, editing.at, signatureHtml(editing.text))
      setEditing(null)
      setStatus({ ok: true, text: t('mailFb.signatures.saved') })
      reload()
      reloadMail(accountId)
    } catch (err) {
      setStatus({ ok: false, text: t('mailFb.signatures.failed', { error: errorText(err) }) })
    }
    setBusy(false)
  }

  return (
    <div className="mail-identities">
      <div className="sr-title">{t('mailPrefs.identities.title')}</div>
      <div className="sr-sub">{t('mailFb.signatures.ncSub')}</div>
      {list.map((a) =>
        editing && key(editing.at) === key(a) ? (
          <div key={key(a)} className="mail-identity-form">
            <div className="shortcut-row-name">{a.name ? `${a.name} <${a.email}>` : a.email}</div>
            <label className="mail-identity-field">
              <span>{t('mailPrefs.identities.signature')}</span>
              <textarea
                className="input mail-signature-input"
                rows={4}
                value={editing.text}
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              />
            </label>
            <div className="imap-actions">
              <button className="btn btn-tertiary small" onClick={() => setEditing(null)}>
                <X size={13} /> {t('common:actions.cancel')}
              </button>
              <button className="btn btn-primary small" disabled={busy} onClick={() => void save()}>
                {busy ? t('common:status.saving') : t('mailFb.signatures.saveInNextcloud')}
              </button>
            </div>
          </div>
        ) : (
          <div key={key(a)} className="shortcut-row">
            <span className="shortcut-row-name">
              {a.signature
                ? t('mailPrefs.identities.withSignature', {
                    who: a.name ? `${a.name} <${a.email}>` : a.email
                  })
                : a.name
                  ? `${a.name} <${a.email}>`
                  : a.email}
            </span>
            <button
              className="link-btn"
              onClick={() => {
                setStatus(null)
                setEditing({ at: a, text: signatureForEditing(a.signature) })
              }}
            >
              <Pencil size={12} /> {t('mailFb.signatures.change')}
            </button>
          </div>
        )
      )}
      {status && <p className={`imap-status${status.ok ? ' ok' : ' error'}`}>{status.text}</p>}
    </div>
  )
}
