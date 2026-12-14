import { useEffect, useState } from 'react'
import { ncSenderAddresses } from '@renderer/api/mail-signatures'
import type { NcSenderAddress } from '@renderer/lib/mail-signature'

// Nextcloud Mail's sender addresses, for Settings → Mail → Signatures: a mail server account's address
// that Nextcloud Mail has too can keep its signature for new messages there as well.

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
