import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Plus, Trash2 } from 'lucide-react'
import type { MailAccountInfo, MailIdentity } from '@shared/mail'
import {
  freeName,
  newSignatureId,
  signatureFor,
  signatureKey,
  withoutSignature,
  type SignatureSet
} from '@renderer/lib/mail-signatures'
import { useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { loadMail } from '@renderer/sync/mail'
import { onceHere } from '@renderer/sync/mail-added'
import {
  changeSignatures,
  ensureSignatures,
  keptInNextcloud,
  type SignatureOwner
} from '@renderer/sync/mail-signatures'
import { matchNcAddress } from '@renderer/lib/mail-signature'
import { useNcSenderAddresses } from './NextcloudSignatures'
import { SignatureEditor } from './SignatureEditor'

// Settings → Mail → Signatures: each address you send from, with its signatures. One is chosen (written
// on) at a time: its name, what it's used for (new messages, replies and forwards) and its text. With
// Nextcloud Mail, the one for new messages is saved there too (it keeps one per address, without a name).

const NONE: never[] = []

export function MailSignatures() {
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  return (
    <>
      {order.map((id) => (
        <ServerSignatures
          key={id}
          accountId={id}
          label={order.length > 1 ? servers[id]?.info.label : undefined}
        />
      ))}
    </>
  )
}

function ServerSignatures({ accountId, label }: { accountId: string; label?: string }) {
  const { t } = useTranslation('settings')
  const accounts = useMail((s) => s.accounts[accountId]?.accounts)
  const failed = useMail((s) => !!s.accounts[accountId]?.error)
  // Mail reads its accounts (and their addresses) when it hasn't yet
  useEffect(() => {
    if (!accounts && !failed) void loadMail(accountId)
  }, [accountId, accounts, failed])
  // An added account shown with more servers is listed with the first
  const owners: SignatureOwner[] = (accounts ?? NONE).flatMap((account: MailAccountInfo) =>
    !onceHere(accountId, account.id)
      ? []
      : account.identities
          .filter((identity: MailIdentity) => identity.email)
          .map((identity: MailIdentity) => ({ accountId, account, identity }))
  )
  // The same address in two accounts has one list of signatures
  const seen = new Set<string>()
  const unique = owners.filter((o) => {
    const key = signatureKey(o.identity.email)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return (
    <div className="mail-sig-server">
      {label && <div className="sr-title">{label}</div>}
      {!accounts ? (
        <p className="imap-note">
          {failed ? t('mailRead.signatures.noAddresses') : t('mailRead.signatures.loading')}
        </p>
      ) : !unique.length ? (
        <p className="imap-note">{t('mailRead.signatures.noAddresses')}</p>
      ) : (
        unique.map((o) => <AddressSignatures key={signatureKey(o.identity.email)} owner={o} />)
      )}
    </div>
  )
}

function AddressSignatures({ owner }: { owner: SignatureOwner }) {
  const { t } = useTranslation('settings')
  const { identity } = owner
  const key = signatureKey(identity.email)
  const set = usePrefs((s) => s.mailSignatures[key])
  useEffect(() => {
    if (!set) ensureSignatures(identity)
  }, [set, identity])
  const [chosen, setChosen] = useState<string | null>(null)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const list = set?.list ?? NONE
  const sig = list.find((s) => s.id === chosen) ?? null
  const nextcloud = keptInNextcloud(owner, set)

  const change = (fn: (s: SignatureSet) => SignatureSet): void =>
    changeSignatures(owner, fn, (saved) =>
      setStatus(
        !saved.ok
          ? { ok: false, text: t('mailRead.signatures.failedNc', { error: saved.error }) }
          : saved.took
            ? { ok: true, text: t('mailRead.signatures.tookNc') }
            : { ok: true, text: t('mailRead.signatures.savedNc') }
      )
    )

  const add = (): void => {
    const id = newSignatureId()
    change((s) => ({
      ...s,
      list: [...s.list, { id, name: freeName(s.list, t('mailRead.signatures.add')), html: '' }],
      // The first one is used for everything
      forNew: s.list.length ? s.forNew : id,
      forReplies: s.list.length ? s.forReplies : id
    }))
    setChosen(id)
  }

  const used = (id: string): string => {
    const forNew = set?.forNew === id
    const forReplies = set?.forReplies === id
    return forNew && forReplies
      ? t('mailRead.signatures.usedBoth')
      : forNew
        ? t('mailRead.signatures.usedNew')
        : forReplies
          ? t('mailRead.signatures.usedReplies')
          : ''
  }

  return (
    <div className="mail-sig-address">
      <div className="mail-sig-address-head">
        {identity.name ? `${identity.name} <${identity.email}>` : identity.email}
      </div>
      {!list.length && <p className="imap-note">{t('mailRead.signatures.empty')}</p>}
      <div className="mail-sig-list" role="list">
        {list.map((s) => (
          <button
            key={s.id}
            role="listitem"
            className={`mail-sig-row${s.id === chosen ? ' chosen' : ''}`}
            aria-current={s.id === chosen || undefined}
            onClick={() => setChosen(s.id === chosen ? null : s.id)}
          >
            <span className="mail-sig-row-name">{s.name || t('mailRead.signatures.add')}</span>
            <span className="mail-sig-row-use">{used(s.id)}</span>
          </button>
        ))}
      </div>
      {sig && (
        <div className="mail-sig-form">
          <div className="mail-sig-form-head">
            <label className="mail-sig-name">
              <span>{t('mailRead.signatures.name')}</span>
              <input
                className="input"
                value={sig.name}
                onChange={(e) => {
                  const name = e.target.value
                  change((s) => ({ ...s, list: s.list.map((x) => (x.id === sig.id ? { ...x, name } : x)) }))
                }}
              />
            </label>
            <div className="mail-sig-use" role="group" aria-label={t('mailRead.signatures.useFor')}>
              <span>{t('mailRead.signatures.useFor')}</span>
              <button
                className={`btn btn-tertiary small${set?.forNew === sig.id ? ' active' : ''}`}
                aria-pressed={set?.forNew === sig.id}
                onClick={() => change((s) => ({ ...s, forNew: s.forNew === sig.id ? null : sig.id }))}
              >
                {set?.forNew === sig.id && <Check size={13} />} {t('mailRead.signatures.forNew')}
              </button>
              <button
                className={`btn btn-tertiary small${set?.forReplies === sig.id ? ' active' : ''}`}
                aria-pressed={set?.forReplies === sig.id}
                onClick={() => change((s) => ({ ...s, forReplies: s.forReplies === sig.id ? null : sig.id }))}
              >
                {set?.forReplies === sig.id && <Check size={13} />} {t('mailRead.signatures.forReplies')}
              </button>
            </div>
            <button
              className="icon-btn small danger"
              title={t('mailRead.signatures.delete')}
              aria-label={t('mailRead.signatures.delete')}
              onClick={() => {
                change((s) => withoutSignature(s, sig.id))
                setChosen(null)
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <SignatureEditor
            id={sig.id}
            html={sig.html}
            name={sig.name}
            onChange={(html) =>
              change((s) => ({ ...s, list: s.list.map((x) => (x.id === sig.id ? { ...x, html } : x)) }))
            }
          />
        </div>
      )}
      <div className="mail-sig-foot">
        <button className="btn btn-tertiary small" onClick={add}>
          <Plus size={13} /> {t('mailRead.signatures.add')}
        </button>
      </div>
      {nextcloud === 'always' ? (
        <p className="imap-note">{t('mailRead.signatures.inNextcloud')}</p>
      ) : (
        <NextcloudChoice
          owner={owner}
          on={!!set?.alsoNextcloud}
          onChange={(on) => change((s) => ({ ...s, alsoNextcloud: on }))}
        />
      )}
      {status && <p className={`imap-status${status.ok ? ' ok' : ' error'}`}>{status.text}</p>}
    </div>
  )
}

/** For a mail server account's address: also keep the one for new messages in Nextcloud Mail */
function NextcloudChoice({
  owner,
  on,
  onChange
}: {
  owner: SignatureOwner
  on: boolean
  onChange: (on: boolean) => void
}) {
  const { t } = useTranslation('settings')
  // Only for an address Nextcloud Mail has too
  const [nc] = useNcSenderAddresses(owner.accountId)
  const none = !usePrefs((s) => signatureFor(s.mailSignatures[signatureKey(owner.identity.email)], 'new'))
  if (keptInNextcloud(owner, { list: [], forNew: null, forReplies: null, alsoNextcloud: true }) === 'no')
    return null
  if (!nc) return null
  const there = matchNcAddress(nc, owner.identity.email)
  // Nextcloud Mail is there, without this address: say why its signatures stay here
  if (!there) return nc.length ? <p className="imap-note">{t('mailRead.signatures.notInNc')}</p> : null
  return (
    <>
      <label className="mail-identity-also">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>{t('mailRead.signatures.alsoNextcloud')}</span>
      </label>
      <p className="imap-note mail-sig-nc-note">
        {t('mailRead.signatures.alsoNextcloudHint')}
        {!on && none && there.signature.trim() && ` ${t('mailRead.signatures.ncHasOne')}`}
      </p>
    </>
  )
}
