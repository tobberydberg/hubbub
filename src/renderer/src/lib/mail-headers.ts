import type { MailAddress } from '@shared/mail'

// Who a message is from and to, as the reader shows it: a short line ("to Anna, Ben, Carl +5 more") that
// opens to every address, and the message's header lines as they came (Show all headers).

/** The first few names to show on the short line, and how many more there are */
export function shortList<A>(list: A[], max = 3): { shown: A[]; more: number } {
  const n = list.length > max + 1 ? max : list.length
  return { shown: list.slice(0, n), more: list.length - n }
}

/**
 * The header lines of a message as it came (up to the first empty line), with the line ends made plain;
 * the whole text when it has no body
 */
export function rawHeaders(source: string): string {
  const text = source.replace(/\r\n?/g, '\n')
  const end = text.indexOf('\n\n')
  return (end >= 0 ? text.slice(0, end) : text).replace(/\n+$/, '')
}

/** Addresses once each (by address, in their first place), leaving out the ones that are no address */
export function distinctAddresses(list: MailAddress[]): MailAddress[] {
  const seen = new Set<string>()
  return list.filter((a) => {
    const k = a.email?.trim().toLowerCase()
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** A Reply-To worth showing: one that isn't just the sender again */
export function replyToShown(replyTo: MailAddress[], from: MailAddress[]): MailAddress[] {
  const senders = new Set(from.map((a) => a.email.toLowerCase()))
  return replyTo.some((a) => !senders.has(a.email.toLowerCase())) ? distinctAddresses(replyTo) : []
}
