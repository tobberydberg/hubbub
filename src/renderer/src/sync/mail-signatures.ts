import { isAddedMail, type MailAccountInfo, type MailIdentity } from '@shared/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { ncSenderAddresses, saveNcSignature } from '@renderer/api/mail-signatures'
import { t } from '@renderer/i18n'
import { matchNcAddress, type NcSenderAddress } from '@renderer/lib/mail-signature'
import { seedSignatures, signatureFor, signatureKey, type SignatureSet } from '@renderer/lib/mail-signatures'
import { usePrefs } from '@renderer/store/prefs'
import { sourceOf } from './mail-invitations'

// Your signatures, kept in Hubbub's settings per sender address (see lib/mail-signatures.ts). The first
// time Mail reads an address, the signature it had becomes its first one. With Nextcloud Mail, the one for
// new messages is saved there too, so Nextcloud Mail's web app writes with it (and a mail server account's
// address can do the same when Nextcloud Mail has it too).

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

/**
 * Changes an address's signatures. When the one for new messages changed (another one, or its text) and
 * it's kept in Nextcloud Mail too, it's saved there a moment later; `done` hears how that went (null:
 * saved, else why not)
 */
export function changeSignatures(
  owner: SignatureOwner,
  fn: (set: SignatureSet) => SignatureSet,
  done?: (error: string | null) => void
): void {
  const key = signatureKey(owner.identity.email)
  const prefs = usePrefs.getState()
  const before = prefs.mailSignatures[key] ?? ensureSignatures(owner.identity)
  const after = fn(before)
  usePrefs.getState().set({ mailSignatures: { ...usePrefs.getState().mailSignatures, [key]: after } })
  const html = (s: SignatureSet): string => signatureFor(s, 'new')?.html ?? ''
  const turnedOn = !before.alsoNextcloud && after.alsoNextcloud
  if ((html(before) === html(after) && !turnedOn) || keptInNextcloud(owner, after) === 'no') return
  clearTimeout(pending.get(key))
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key)
      void (async () => {
        try {
          const at = await ncAddressOf(owner)
          if (!at) throw new Error(t('mail:mailRead.signatures.notInNextcloud'))
          await saveNcSignature(owner.accountId, at, html(signaturesOf(owner.identity.email) ?? after))
          done?.(null)
        } catch (err) {
          done?.(err instanceof Error ? err.message : String(err))
        }
      })()
    }, 1500)
  )
}
