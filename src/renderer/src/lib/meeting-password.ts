// The password guests need to join a meeting by its link: one made up here when the server can't make
// one, and what a password may be.

/** Letters and digits that can't be mistaken for one another when read out or copied by hand */
const LOWER = 'abcdefghijkmnpqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '-_.!?+*#'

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
  if (!password.trim()) return 'The password can’t be only spaces.'
  if (/[\r\n]/.test(password)) return 'The password has to be on one line.'
  if (password.length > PASSWORD_MAX) return `The password can be at most ${PASSWORD_MAX} characters long.`
  return null
}
