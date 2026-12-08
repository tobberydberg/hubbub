import { app } from 'electron'
import en from '../renderer/src/locales/en/main.json'
import sv from '../renderer/src/locales/sv/main.json'
import { readJson } from './storage'

// The main process's own strings (menus, the tray, dialogs) in the window's language: a small loader over
// the same JSON files the window uses (locales/<language>/main.json), without i18next. The window tells the
// language through the desktop settings (see desktop.ts); until it has, the last one it told is used, or the
// system's (Swedish when the system is, else English). {{name}} is filled in, and a key with _one/_other
// forms is picked by {{count}}.

export type MainLanguage = 'en' | 'sv'

type Tree = { [key: string]: string | Tree }
type Paths<T> = {
  [K in keyof T & string]: T[K] extends string
    ? K extends `${infer B}_${'one' | 'other'}`
      ? B
      : K
    : `${K}.${Paths<T[K]>}`
}[keyof T & string]

/** A key of main.json, e.g. 'menu.quit' */
export type MainKey = Paths<typeof en>

const STRINGS: Record<MainLanguage, Tree> = { en, sv }

let current: MainLanguage | null = null
const listeners = new Set<() => void>()

export function mainLanguage(): MainLanguage {
  if (!current) {
    try {
      const saved = readJson<{ language?: string }>('desktop-settings.json', {}).language
      current =
        saved === 'en' || saved === 'sv'
          ? saved
          : app.getPreferredSystemLanguages()[0]?.toLowerCase().startsWith('sv')
            ? 'sv'
            : 'en'
    } catch {
      // Without the app's settings or the system's languages (a part tested on its own): English, for now
      return 'en'
    }
  }
  return current
}

/** Changes the language; menus and the tray built from it are built again */
export function setMainLanguage(language: MainLanguage): void {
  if (language === mainLanguage()) return
  current = language
  // A copy: a listener may stop and start listening again (the menu does), which would add to the set being walked
  for (const listener of [...listeners]) listener()
}

/** Calls back when the language changes; returns how to stop */
export function onLanguageChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function lookup(tree: Tree, key: string): string | undefined {
  let node: string | Tree | undefined = tree
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined
  return typeof node === 'string' ? node : undefined
}

/** The string for a key in the current language (English when it's missing there) */
export function mt(key: MainKey, vars: Record<string, string | number> = {}): string {
  const language = mainLanguage()
  let full: string = key
  if (typeof vars.count === 'number') {
    const form = new Intl.PluralRules(language).select(vars.count)
    if (lookup(STRINGS.en, `${key}_${form}`) !== undefined) full = `${key}_${form}`
    else if (lookup(STRINGS.en, `${key}_other`) !== undefined) full = `${key}_other`
  }
  const text = lookup(STRINGS[language], full) ?? lookup(STRINGS.en, full) ?? key
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m))
}
