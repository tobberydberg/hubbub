// Hubbub links: a Nextcloud link with "hubbub" in place of "https", such as
// hubbub://cloud.example.com/call/abc123#message_42, so other apps can open a conversation, a message,
// a person, a file or the calendar in Hubbub (see "Hubbub links" in the README).

export const LINK_SCHEME = 'hubbub'

/** Longer than any link Hubbub makes; anything longer is not looked at */
const MAX_LENGTH = 2048

/** Whether a value is a Hubbub link worth looking at: the scheme, a server, and a sensible length */
export function isHubbubLink(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_LENGTH) return false
  if (!/^hubbub:\/\/[^/?#\s]/i.test(value)) return false
  try {
    return new URL(value).host !== ''
  } catch {
    return false
  }
}

/** The Hubbub link on a command line: Windows and Linux start Hubbub with the link as an argument */
export function hubbubLinkIn(argv: readonly string[]): string | undefined {
  return argv.find(isHubbubLink)
}

/** Whether a value is an email link (mailto:), of a sensible length */
export function isMailtoLink(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 8192 && /^mailto:/i.test(value) && !/[\r\n]/.test(value)
}

/** A Hubbub link or an email link on a command line (Hubbub can be the app for both) */
export function incomingLinkIn(argv: readonly string[]): string | undefined {
  return argv.find((a) => isHubbubLink(a) || isMailtoLink(a))
}

/** The Hubbub link of a Nextcloud link */
export function toHubbubLink(link: string): string {
  return link.replace(/^https?:/i, `${LINK_SCHEME}:`)
}
