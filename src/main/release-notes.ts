import { convert, type FormatCallback } from 'html-to-text'
import type { UpdateNote, UpdateOffer } from '@shared/ipc'
import { mainLanguage, mt } from './i18n'

// What's new in each version an update brings, from the release notes electron-updater gives: with
// fullChangelog, a { version, note } for each release on GitHub newer than the running version, up to the one
// offered, the note being the release's HTML from GitHub's release feed. They become plain text here, so the
// window never renders HTML from outside: headings on lines of their own, "• " for bullets, links as their
// text, and nothing of scripts, styles, images or anything else that isn't text.

/** A version's notes are cut at about this many characters, and all of them together at TOTAL */
export const NOTE_MAX = 6000
export const TOTAL_MAX = 24_000

/** GitHub's release bodies end each line written with a <br>: the lines are one paragraph */
const space: FormatCallback = (_elem, _walk, builder) => builder.addInline(' ')

const TEXT_OPTIONS = {
  wordwrap: false as const,
  formatters: { space },
  selectors: [
    { selector: 'a', options: { ignoreHref: true } },
    { selector: 'br', format: 'space' },
    { selector: 'hr', format: 'skip' },
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((selector) => ({
      selector,
      options: { uppercase: false, leadingLineBreaks: 2, trailingLineBreaks: 1 }
    })),
    { selector: 'ul', options: { itemPrefix: '• ', leadingLineBreaks: 1, trailingLineBreaks: 1 } },
    { selector: 'ol', options: { leadingLineBreaks: 1, trailingLineBreaks: 1 } },
    { selector: 'table', format: 'dataTable' },
    // Nothing that isn't text in the notes, whatever it holds
    ...[
      'img',
      'picture',
      'video',
      'audio',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
      'canvas',
      'script',
      'style',
      'noscript',
      'template',
      'head',
      'title',
      'textarea',
      'select',
      'button',
      'input',
      'form'
    ].map((selector) => ({ selector, format: 'skip' }))
  ]
}

/** Control characters, but not tabs and line ends */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g

/** A release's note (HTML) as plain text */
export function noteText(html: string): string {
  return convert(html, TEXT_OPTIONS)
    .replace(CONTROL, '')
    .replace(/[ \t\u00a0]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Text cut to about `max` characters, at the end of a line or a word, ending with "…" */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  const line = head.lastIndexOf('\n')
  const word = head.lastIndexOf(' ')
  const at = line > max * 0.6 ? line : word > max * 0.6 ? word : max
  return `${head.slice(0, at).trimEnd()} …`
}

type Version = { core: [number, number, number]; pre: string | null }

function parseVersion(v: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v.trim())
  return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4] ?? null } : null
}

/** Like semver: a prerelease comes before its version; prereleases compare as text (enough here) */
function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i]
  if (a.pre === b.pre) return 0
  if (a.pre === null) return 1
  if (b.pre === null) return -1
  return a.pre.localeCompare(b.pre, 'en', { numeric: true })
}

/**
 * The notes of each version from after `from` up to `to`, newest first, as plain text and cut to NOTE_MAX
 * each and TOTAL_MAX together (an older version past that keeps only its name; `more` says the rest is on
 * its release page). `raw` is UpdateInfo.releaseNotes: a list by version, or the offered version's note
 * alone. Prereleases are left out, as Hubbub only offers them to someone running one.
 */
export function releaseNotes(raw: unknown, from: string, to: string): UpdateNote[] {
  const start = parseVersion(from)
  const end = parseVersion(to)
  let notes: { version: string; html: string }[]
  if (typeof raw === 'string') notes = [{ version: to, html: raw }]
  else if (Array.isArray(raw)) {
    notes = raw.flatMap((n: unknown) => {
      if (!n || typeof n !== 'object') return []
      const { version, note } = n as { version?: unknown; note?: unknown }
      if (typeof version !== 'string') return []
      const v = parseVersion(version)
      if (!v || !start || !end) return []
      if (compare(v, start) <= 0 || compare(v, end) > 0) return []
      if (v.pre && !start.pre) return []
      return [{ version: version.replace(/^v/, ''), html: typeof note === 'string' ? note : '' }]
    })
    notes.sort((a, b) => compare(parseVersion(b.version)!, parseVersion(a.version)!))
    notes = notes.filter((n, i) => i === 0 || n.version !== notes[i - 1].version)
  } else return []

  let left = TOTAL_MAX
  return notes.map(({ version, html }) => {
    const full = noteText(html)
    const text = left > 200 ? cut(full, Math.min(NOTE_MAX, left)) : ''
    left -= text.length
    return text.length < full.length ? { version, text, more: true } : { version, text }
  })
}

/**
 * For the menu's answer, when an update brings more than one version: "You have 0.14.0. This update takes
 * you to 0.18.1, which includes 0.15.0, 0.16.0, 0.17.0 and 0.18.0." Otherwise ''.
 */
export function includedVersions(offer: UpdateOffer): string {
  const others = offer.notes.map((n) => n.version).filter((v) => v !== offer.version)
  if (!others.length) return ''
  const list = new Intl.ListFormat(mainLanguage() === 'sv' ? 'sv' : 'en-GB', { type: 'conjunction' })
  return mt('updates.takesYou', {
    from: offer.from,
    version: offer.version,
    versions: list.format(others.reverse())
  })
}
