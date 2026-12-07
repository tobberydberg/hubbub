import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { END, START, shortcutsMarkdown, withShortcuts } from './shortcuts-markdown'

// docs/keyboard-shortcuts.md is made from lib/keyboard-shortcuts.ts. When this fails, run
// `npm run docs:shortcuts` to write the page afresh.

const PAGE = resolve(__dirname, '../../../../docs/keyboard-shortcuts.md')

describe('the keyboard shortcuts page', () => {
  it('matches the list of shortcuts (npm run docs:shortcuts writes it)', async () => {
    await expect(withShortcuts(readFileSync(PAGE, 'utf8'))).toMatchFileSnapshot(PAGE)
  })

  it('keeps what is written around the tables', () => {
    const page = `# Title\n\nIntro.\n\n${START}\nOLD TABLE\n${END}\n\nAfter.\n`
    const made = withShortcuts(page)
    expect(made.startsWith(`# Title\n\nIntro.\n\n${START}\n\n## Everywhere`)).toBe(true)
    expect(made.endsWith(`\n\n${END}\n\nAfter.\n`)).toBe(true)
    expect(made).not.toContain('OLD TABLE')
  })

  it('shows the keys of each platform', () => {
    const md = shortcutsMarkdown()
    expect(md).toContain(
      '| Find a conversation or person on any server | <kbd>⌘</kbd><kbd>K</kbd> | <kbd>Ctrl</kbd><kbd>K</kbd> |'
    )
    expect(md).toContain('<kbd>G</kbd> then <kbd>I</kbd>')
  })

  it('needs its markers', () => {
    expect(() => withShortcuts('# No markers')).toThrow()
  })
})
