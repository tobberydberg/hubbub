import { isAddedMail, type MailAccountInfo, type MailIdentity } from '@shared/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { ncSenderAddresses, saveNcSignature } from '@renderer/api/mail-signatures'
import { t } from '@renderer/i18n'
import { matchNcAddress, signatureHtml, type NcSenderAddress } from '@renderer/lib/mail-signature'
import {
  changesForNextcloud,
  cleanSignature,
  seedSignatures,
  signatureFor,
  signatureKey,
  withTakenSignature,
  type SignatureSet
} from '@renderer/lib/mail-signatures'
import { showToast } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { sourceOf } from './mail-invitations'

// Your signatures, kept in Hubbub's settings per sender address (see lib/mail-signatures.ts). The first
// time Mail reads an address, the signature it had becomes its first one. With Nextcloud Mail, the one for
// new messages is saved there too, so Nextcloud Mail's web app writes with it (and a mail server account's
// address can do the same when Nextcloud Mail has it too). Nextcloud Mail keeps one signature per address,
// without a name: the others, and the names, stay in Hubbub. Nothing else keeps them on the server.

/** An address's signatures, if it has any kept */
export const signaturesOf = (email: string): SignatureSet | undefined =>
  usePrefs.getState().mailSignatures[signatureKey(email)]

/** An address's signatures: kept, or (the first time) made from the signature it had */
export function ensureSignatures(identity: MailIdentity): SignatureSet {
  const kept = signaturesOf(identity.email)
  if (kept) return kept
  const set = seedSignatures(
    identity.signature,
    t('mail:mailRead.signatures.firstName'),
    identity.signatureText
  )
  const prefs = usePrefs.getState()
  prefs.set({ mailSignatures: { ...prefs.mailSignatures, [signatureKey(identity.email)]: set } })
  return set
}

/** Mail read its accounts: each address gets its signatures, the first time from the one it had */
export function seedAccountSignatures(accounts: MailAccountInfo[]): void {
  for (const a of accounts) for (const i of a.identities) if (i.email) ensureSignatures(i)
}

/** The signature for a message from this address: a new one, or a reply or forward */
export function signatureForMessage(identity: MailIdentity | undefined, use: 'new' | 'reply') {
  return identity?.email ? signatureFor(ensureSignatures(identity), use) : null
}

/** Where an address is in Hubbub: the server, the mail account and the address */
export interface SignatureOwner {
  accountId: string
  account: MailAccountInfo
  identity: MailIdentity
}

/** Whether the one for new messages goes to Nextcloud Mail too: always with it, else when chosen */
export function keptInNextcloud(
  owner: SignatureOwner,
  set: SignatureSet | undefined
): 'always' | 'chosen' | 'no' {
  if (isMsMail(owner.account.id)) return 'no'
  // An added account is a mail server of its own, whichever way the server reads its mail
  if (sourceOf(owner.accountId) === 'nextcloud' && !isAddedMail(owner.account.id)) return 'always'
  return set?.alsoNextcloud ? 'chosen' : 'no'
}

/** The address in Nextcloud Mail to save its signature at */
async function ncAddressOf(owner: SignatureOwner): Promise<NcSenderAddress | undefined> {
  const { account, identity } = owner
  if (sourceOf(owner.accountId) === 'nextcloud' && !isAddedMail(account.id))
    return {
      email: identity.email,
      name: identity.name,
      account: Number(account.id),
      ...(identity.aliasId !== undefined ? { aliasId: identity.aliasId } : {}),
      signature: ''
    }
  return matchNcAddress(await ncSenderAddresses(owner.accountId), identity.email)
}

const pending = new Map<string, ReturnType<typeof setTimeout>>()
/** Addresses whose keeping in Nextcloud Mail was just turned on, until that's been done */
const turningOn = new Set<string>()

/** How saving in Nextcloud Mail went: saved, the signature Nextcloud Mail had taken in instead, or why not */
export type NcSaved = { ok: true; took?: boolean } | { ok: false; error: string }

/**
 * Changes an address's signatures. When the one for new messages changed (another one, or its text) and
 * it's kept in Nextcloud Mail too, it's saved there a moment later; `done` hears how that went. Turned on
 * while Hubbub has none for new messages, the one Nextcloud Mail has is taken in instead of being wiped out.
 * When it fails, a notice says so too (Settings may be closed by then).
 */
export function changeSignatures(
  owner: SignatureOwner,
  fn: (set: SignatureSet) => SignatureSet,
  done?: (saved: NcSaved) => void
): void {
  const key = signatureKey(owner.identity.email)
  const prefs = usePrefs.getState()
  const before = prefs.mailSignatures[key] ?? ensureSignatures(owner.identity)
  const after = fn(before)
  store(key, after)
  if (!changesForNextcloud(before, after) || keptInNextcloud(owner, after) === 'no') return
  if (!before.alsoNextcloud && after.alsoNextcloud) turningOn.add(key)
  clearTimeout(pending.get(key))
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key)
      void (async () => {
        const turned = turningOn.delete(key)
        try {
          const at = await ncAddressOf(owner)
          if (!at) throw new Error(t('mail:mailRead.signatures.notInNextcloud'))
          const now = signaturesOf(owner.identity.email) ?? after
          const html = signatureFor(now, 'new')?.html ?? ''
          if (turned && !html.trim() && at.signature.trim()) {
            store(
              key,
              withTakenSignature(
                now,
                cleanSignature(signatureHtml(at.signature)),
                t('mail:mailRead.signatures.fromNextcloud')
              )
            )
            done?.({ ok: true, took: true })
            return
          }
          await saveNcSignature(owner.accountId, at, html)
          done?.({ ok: true })
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err)
          showToast(t('mail:mailRead.signatures.ncFailed', { email: owner.identity.email, error }), 'error')
          done?.({ ok: false, error })
        }
      })()
    }, 1500)
  )
}

function store(key: string, set: SignatureSet): void {
  usePrefs.getState().set({ mailSignatures: { ...usePrefs.getState().mailSignatures, [key]: set } })
}
