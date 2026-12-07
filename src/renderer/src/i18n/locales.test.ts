import { readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { NAMESPACES, resources } from './resources'

// Every language has every string English has, and no others, with the same {{variables}} and <tags>, and
// none left empty. English is the source (see CONTRIBUTING.md → Translations).

type Tree = { [key: string]: string | Tree }

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.set(path, value)
    else for (const [k, v] of flatten(value, path)) out.set(k, v)
  }
  return out
}

/** The plural forms of a key share it, less their suffix (key_one, key_other) */
const PLURAL = /_(zero|one|two|few|many|other)$/

const variables = (text: string): string[] =>
  [...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}|<(\/?\w+)\s*\/?>|\$t\(([^)]+)\)/g)]
    .map((m) => m[1] ?? m[2] ?? m[3])
    .sort()

const languages = Object.keys(resources) as (keyof typeof resources)[]
const english = resources.en as unknown as Record<string, Tree>

describe('translations', () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../locales')

  it('has a file for every namespace in every language, and no file left out', () => {
    for (const language of languages) {
      const files = readdirSync(resolve(dir, language))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.replace(/\.json$/, ''))
        .sort()
      expect(files, language).toEqual([...NAMESPACES].sort())
    }
  })

  for (const language of languages.filter((l) => l !== 'en')) {
    const other = resources[language] as unknown as Record<string, Tree>
    for (const ns of NAMESPACES) {
      it(`${language}/${ns} has the same keys and variables as English`, () => {
        const en = flatten(english[ns])
        const tr = flatten(other[ns])
        // Languages may have other plural forms than English; the keys without them must match
        const base = (keys: Iterable<string>): string[] =>
          [...new Set([...keys].map((k) => k.replace(PLURAL, '')))].sort()
        expect(base(tr.keys()), 'keys').toEqual(base(en.keys()))
        for (const [key, text] of tr) {
          const source = en.get(key) ?? en.get(key.replace(PLURAL, '_other'))
          if (source === undefined) continue
          // "One file" may leave out the {{count}} that "{{count}} files" has
          const drop = (v: string[]): string[] => (PLURAL.test(key) ? v.filter((x) => x !== 'count') : v)
          expect(drop(variables(text)), `${ns}:${key}`).toEqual(drop(variables(source)))
        }
      })
    }
  }

  for (const language of languages) {
    it(`${language} has no empty strings`, () => {
      for (const ns of NAMESPACES) {
        const all = flatten((resources[language] as unknown as Record<string, Tree>)[ns])
        for (const [key, text] of all) expect(text.trim(), `${language}/${ns}:${key}`).not.toBe('')
      }
    })
  }
})
