// Is a certificate here already in Nextcloud Mail? Its list gives no fingerprint or serial, only the
// address, the name and the end of validity, so those tell the same certificate apart from an older one.

export interface ServerCertificate {
  id: number
  emailAddress: string
  hasKey: boolean
  /** notAfter in seconds */
  info?: { commonName?: string; notAfter?: number }
}

export type ServerCopy =
  /** The same certificate, with its key, is on the server */
  | { state: 'there'; id: number }
  /** Older certificates for its address are there: this one can replace them */
  | { state: 'older'; ids: number[] }
  | { state: 'none' }

export function serverCopy(
  local: { emails: string[]; name: string; notAfter: number | null },
  certs: ServerCertificate[]
): ServerCopy {
  const emails = new Set(local.emails.map((e) => e.toLowerCase()))
  const mine = certs.filter((c) => emails.has(c.emailAddress.toLowerCase()))
  const end = local.notAfter == null ? null : Math.floor(local.notAfter / 1000)
  const same = mine.find(
    (c) =>
      c.hasKey &&
      end != null &&
      c.info?.notAfter === end &&
      (!c.info.commonName || !local.name || c.info.commonName === local.name)
  )
  if (same) return { state: 'there', id: same.id }
  const older = mine.filter((c) => end != null && c.info?.notAfter != null && c.info.notAfter < end)
  return older.length ? { state: 'older', ids: older.map((c) => c.id) } : { state: 'none' }
}
