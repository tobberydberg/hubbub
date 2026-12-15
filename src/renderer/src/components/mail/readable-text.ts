import { useEffect } from 'react'
import { parseColor, readableRules } from '@renderer/lib/mail-dark'

// In a dark theme, text the writer coloured too dark to read on the composer's background (black, a dark
// blue) shows in a readable colour while writing, as the quoted original does. Only shown: a style sheet
// beside the editor names those bits of text by their place in it (lib/mail-dark.ts readableRules), and
// nothing in what's written changes, so what's saved and sent keeps the colour chosen. Kept up to date as
// the text and the theme change.

/** The quoted original has a rule of its own (styles/app.css) */
const QUOTED = 'blockquote[type="cite"]'

/** Shows dark text in `editor` readably in a dark theme; `scope` is a selector for the editor */
export function useReadableText(editor: HTMLElement | null, scope: string): void {
  useEffect(() => {
    const win = editor?.ownerDocument.defaultView
    if (!editor || !win) return
    const doc = editor.ownerDocument
    const style = doc.createElement('style')
    doc.head.appendChild(style)
    let frame = 0
    const update = (): void => {
      frame = 0
      // Read with these rules off: the colours chosen, not the ones shown
      style.textContent = ''
      if (doc.documentElement.dataset.dark !== 'true') return
      const page = parseColor(win.getComputedStyle(doc.body).backgroundColor) ?? [0, 0, 0]
      style.textContent = readableRules(editor, page, scope, QUOTED)
    }
    const later = (): void => {
      if (!frame) frame = win.requestAnimationFrame(update)
    }
    update()
    const written = new win.MutationObserver(later)
    written.observe(editor, { childList: true, subtree: true, characterData: true, attributes: true })
    // The theme changing: dark or not, and its colours
    const theme = new win.MutationObserver(later)
    theme.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-dark', 'style'] })
    return () => {
      written.disconnect()
      theme.disconnect()
      if (frame) win.cancelAnimationFrame(frame)
      style.remove()
    }
  }, [editor, scope])
}
