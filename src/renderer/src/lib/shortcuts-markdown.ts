import {
  SHORTCUTS,
  SHORTCUT_AREAS,
  keyGlyphs,
  keysOn,
  type Platform,
  type Shortcut
} from './keyboard-shortcuts'

// The keyboard shortcuts page of the documentation (docs/keyboard-shortcuts.md), made from the same list as
// the overlay: everything between the two markers is written by `npm run docs:shortcuts`, and a test fails
// when it no longer matches the list.

export const START =
  '<!-- shortcuts:start (made by npm run docs:shortcuts: edit lib/keyboard-shortcuts.ts) -->'
export const END = '<!-- shortcuts:end -->'

const keys = (s: Shortcut, platform: Platform): string =>
  keysOn(s, platform)
    .map((c) =>
      keyGlyphs(c, platform)
        .map((g) => `<kbd>${g}</kbd>`)
        .join('')
    )
    .join(s.sequence ? ' then ' : ' or ')

/** The tables, one per area, with the keys for macOS and for Windows and Linux */
export function shortcutsMarkdown(list = SHORTCUTS): string {
  return SHORTCUT_AREAS.filter((a) => list.some((s) => s.area === a.id))
    .map((a) =>
      [
        `## ${a.name}`,
        '',
        '| What it does | macOS | Windows and Linux |',
        '| --- | --- | --- |',
        ...list
          .filter((s) => s.area === a.id)
          .map(
            (s) =>
              `| ${s.description}${s.when ? ` <br>_${s.when}_` : ''} | ${keys(s, 'mac')} | ${keys(s, 'other')} |`
          )
      ].join('\n')
    )
    .join('\n\n')
}

/** The page with the tables between its markers made afresh */
export function withShortcuts(page: string): string {
  const start = page.indexOf(START)
  const end = page.indexOf(END)
  if (start < 0 || end < start) throw new Error('The page has no shortcut markers')
  return `${page.slice(0, start + START.length)}\n\n${shortcutsMarkdown()}\n\n${page.slice(end)}`
}
