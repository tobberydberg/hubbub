// The formatting bar of the message box and of a message being edited: Markdown markers around the
// selection, Mattermost style, and the shortcuts for the two used most.

import { t } from '@renderer/i18n'

export type FormatKind = 'bold' | 'italic' | 'strike' | 'link' | 'code' | 'quote' | 'ul' | 'ol'

export interface Formatted {
  value: string
  /** The selection afterwards: what was wrapped (or its placeholder), or the end of the changed lines */
  caret: [number, number]
}

/** Wraps the selection `a`–`b` of `value` with Markdown markers, or prefixes its lines */
export function applyFormat(value: string, a: number, b: number, kind: FormatKind): Formatted {
  const sel = value.slice(a, b)
  const wrap = (pre: string, post = pre, placeholder = ''): Formatted => {
    const inner = sel || placeholder
    const next = value.slice(0, a) + pre + inner + post + value.slice(b)
    return { value: next, caret: [a + pre.length, a + pre.length + inner.length] }
  }
  const prefixLines = (prefix: (i: number) => string): Formatted => {
    const lineStart = value.lastIndexOf('\n', a - 1) + 1
    const block = value.slice(lineStart, b)
    const replaced = block
      .split('\n')
      .map((l, i) => prefix(i) + l)
      .join('\n')
    const next = value.slice(0, lineStart) + replaced + value.slice(b)
    return { value: next, caret: [lineStart + replaced.length, lineStart + replaced.length] }
  }
  switch (kind) {
    case 'bold':
      return wrap('**', '**', t('chat:composer.sample.bold'))
    case 'italic':
      return wrap('*', '*', t('chat:composer.sample.italic'))
    case 'strike':
      return wrap('~~', '~~', t('chat:composer.sample.strikethrough'))
    case 'code':
      return sel.includes('\n') ? wrap('```\n', '\n```') : wrap('`', '`', t('chat:composer.sample.code'))
    case 'link': {
      const text = sel || t('chat:composer.sample.linkText')
      const next = value.slice(0, a) + `[${text}](url)` + value.slice(b)
      const urlStart = a + text.length + 3
      return { value: next, caret: [urlStart, urlStart + 3] }
    }
    case 'quote':
      return prefixLines(() => '> ')
    case 'ul':
      return prefixLines(() => '- ')
    case 'ol':
      return prefixLines((i) => `${i + 1}. `)
  }
}

/** ⌘B and ⌘I (Ctrl on Windows and Linux) in a text field: the format they stand for */
export function formatShortcut(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>,
  mac: boolean
): FormatKind | null {
  const mod = mac ? e.metaKey : e.ctrlKey
  if (!mod || e.shiftKey) return null
  return e.key === 'b' ? 'bold' : e.key === 'i' ? 'italic' : null
}
