import type { NcSenderAddress } from '@renderer/lib/mail-signature'

// Nextcloud Mail's sender addresses and their signatures, read and changed through its API: also when Mail
// in Hubbub reads a mail server directly (Settings → Accounts), to keep a signature the same in both.

const MAIL = '/index.php/apps/mail/api'

interface NcAccountSignatures {
  id: number
  name?: string
  emailAddress: string
  signature?: string | null
  aliases?: { id: number; name?: string | null; alias: string; signature?: string | null }[]
}

/** The addresses Nextcloud Mail sends from on this server, each with its signature; none without the app */
export async function ncSenderAddresses(accountId: string): Promise<NcSenderAddress[]> {
  const res = await window.hubbub.ocs<NcAccountSignatures[]>({
    accountId,
    method: 'GET',
    path: `${MAIL}/accounts`
  })
  if (!res.ok || !Array.isArray(res.data)) return []
  return res.data.flatMap((a) => [
    { email: a.emailAddress, name: a.name ?? '', account: a.id, signature: a.signature ?? '' },
    ...(a.aliases ?? []).map((al) => ({
      email: al.alias,
      name: al.name || a.name || '',
      account: a.id,
      aliasId: al.id,
      signature: al.signature ?? ''
    }))
  ])
}

/** Replaces an address's signature in Nextcloud Mail (HTML; empty for none) */
export async function saveNcSignature(
  accountId: string,
  to: NcSenderAddress,
  signature: string
): Promise<void> {
  const path =
    to.aliasId === undefined
      ? `${MAIL}/accounts/${to.account}/signature`
      : `${MAIL}/accounts/${to.account}/aliases/${to.aliasId}/signature`
  const res = await window.hubbub.ocs({
    accountId,
    method: 'PUT',
    path,
    body: { signature: signature || null }
  })
  if (!res.ok) {
    const data = res.data as { message?: string } | null
    throw new Error(data?.message || res.error || `HTTP ${res.status}`)
  }
}
