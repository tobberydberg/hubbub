import { t } from '@renderer/i18n'

// The password guests need to join a meeting by its link: one made up here when the server can't make
// one, what a password may be, and the line about it in an invitation's text.

/** Letters and digits that can't be mistaken for one another when read out or copied by hand */
const LOWER = 'abcdefghijkmnpqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
/** Symbols that mean nothing in Markdown, where descriptions are shown as Markdown (the iPhone app) */
const SYMBOLS = '-.!?+=%'

/** Longer than Nextcloud's own (10 by default), so it passes the usual password policies too */
const LENGTH = 16

/** The longest password Hubbub sets; Talk stores a hash, so any length works, but it has to be typed */
export const PASSWORD_MAX = 200

/** A uniformly random index below n, from the system's random source */
function randomBelow(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}

/** A strong random password with lower and upper case letters, digits and a symbol or two */
export function localPassword(length = LENGTH): string {
  const all = LOWER + UPPER + DIGITS + SYMBOLS
  // One of each kind, for policies that ask for them; the rest from all of them
  const chars = [LOWER, UPPER, DIGITS, SYMBOLS].map((set) => set[randomBelow(set.length)])
  while (chars.length < length) chars.push(all[randomBelow(all.length)])
  // Shuffled, so the kinds aren't always in the same places
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** What's wrong with a password before the server is asked (its policy is the server's to say), or null */
export function passwordProblem(password: string): string | null {
  if (!password.trim()) return t('calls:password.problem.spaces')
  if (/[\r\n]/.test(password)) return t('calls:password.problem.oneLine')
  if (password.length > PASSWORD_MAX) return t('calls:password.problem.tooLong', { max: PASSWORD_MAX })
  return null
}

// The lines below go into the invitation on the server, and are found there again by their text: they
// stay in English whatever the window's language.

/** The invitation's line with the password, next to the link to join */
export const PASSWORD_LINE = 'Password for guests:'
/** The invitation's line when the password isn't in it */
export const ASK_FOR_PASSWORD = 'Guests need the password from the organizer.'

const PASSWORD_LINE_RE = /^[ \t]*Password for guests:[ \t]*(\S.*?)[ \t]*$/m
const ANY_PASSWORD_LINE_RE =
  /^[ \t]*(?:Password for guests:.*|Guests need the password from the organizer\.)[ \t]*(?:\r?\n|$)/gm

/** The password an invitation's text gives guests, if it does */
export function invitePasswordIn(text: string | undefined): string | undefined {
  return text ? PASSWORD_LINE_RE.exec(text)?.[1] : undefined
}

/** Whether an invitation's text says anything about the password (gives it, or says to ask for it) */
export const mentionsPassword = (text: string | undefined): boolean =>
  !!text && withoutPasswordLines(text) !== text.replace(/^\n+|\s+$/g, '')

/** The text without its lines about the password */
export function withoutPasswordLines(text: string): string {
  return text
    .replace(ANY_PASSWORD_LINE_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\s+$/g, '')
}

/**
 * An invitation's text with the line about the password: the password itself when `include`, else that
 * guests ask the organizer; none without a password. The line goes right after the conversation's link
 * when the text has it ("Talk conversation: …"), else at the end.
 */
export function withInvitePassword(text: string, password: string | null, include: boolean): string {
  if (!password) return withoutPasswordLines(text)
  return withPasswordLine(text, include ? `${PASSWORD_LINE} ${password}` : ASK_FOR_PASSWORD)
}

/** An invitation's text saying to ask the organizer for the password (one Hubbub doesn't know) */
export const withAskForPassword = (text: string): string => withPasswordLine(text, ASK_FOR_PASSWORD)

function withPasswordLine(text: string, line: string): string {
  const rest = withoutPasswordLines(text)
  const lines = rest ? rest.split('\n') : []
  const at = lines.findIndex((l) => l.startsWith('Talk conversation: '))
  if (at >= 0) {
    lines.splice(at + 1, 0, line)
    return lines.join('\n')
  }
  return rest ? `${rest}\n\n${line}` : line
}

/**
 * What an organizer's invitation says that no longer fits the password (now `password`, null once
 * removed, given in it or not), or null when it fits: then there's nothing to update.
 */
export function invitationOutOfDate(
  text: string | undefined,
  password: string | null,
  include: boolean
): string | null {
  const given = invitePasswordIn(text)
  if (password && include) {
    if (given === password) return null
    return given ? t('calls:password.outOfDate.oldPassword') : t('calls:password.outOfDate.notYet')
  }
  if (password) {
    if (!given) return null
    return given === password
      ? t('calls:password.outOfDate.gives')
      : t('calls:password.outOfDate.oldPassword')
  }
  return mentionsPassword(text) ? t('calls:password.outOfDate.stillSays') : null
}
