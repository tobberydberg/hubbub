import { useTranslation } from 'react-i18next'
import { Bold, Code, Italic, Link2, List, ListOrdered, Quote, Strikethrough } from 'lucide-react'
import { applyFormat, type FormatKind } from '@renderer/lib/markdown-format'

/** A text field as tall as its text (up to its max-height) */
export function autosize(el: HTMLTextAreaElement | null): void {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

/** Formats the field's selection: `set` gets the new text, and the selection follows once it's shown */
export function formatField(
  el: HTMLTextAreaElement,
  value: string,
  kind: FormatKind,
  set: (value: string) => void
): void {
  const { value: next, caret } = applyFormat(value, el.selectionStart, el.selectionEnd, kind)
  set(next)
  requestAnimationFrame(() => {
    el.focus()
    el.setSelectionRange(caret[0], caret[1])
  })
}

/** The formatting buttons of the message box and of a message being edited. The less used ones
 *  (`fmt-extra`) give way in a narrow toolbar; their Markdown still works. */
export function FormatButtons({ onFormat }: { onFormat: (kind: FormatKind) => void }) {
  const { t } = useTranslation('chat')
  return (
    <>
      <button className="icon-btn small" title={t('composer.format.bold')} onClick={() => onFormat('bold')}>
        <Bold size={16} />
      </button>
      <button
        className="icon-btn small"
        title={t('composer.format.italic')}
        onClick={() => onFormat('italic')}
      >
        <Italic size={16} />
      </button>
      <button
        className="icon-btn small fmt-extra"
        title={t('composer.format.strikethrough')}
        onClick={() => onFormat('strike')}
      >
        <Strikethrough size={16} />
      </button>
      <button className="icon-btn small" title={t('composer.format.link')} onClick={() => onFormat('link')}>
        <Link2 size={16} />
      </button>
      <button className="icon-btn small" title={t('composer.format.code')} onClick={() => onFormat('code')}>
        <Code size={16} />
      </button>
      <button
        className="icon-btn small fmt-extra"
        title={t('composer.format.quote')}
        onClick={() => onFormat('quote')}
      >
        <Quote size={16} />
      </button>
      <button
        className="icon-btn small fmt-extra"
        title={t('composer.format.bulletedList')}
        onClick={() => onFormat('ul')}
      >
        <List size={16} />
      </button>
      <button
        className="icon-btn small fmt-extra"
        title={t('composer.format.numberedList')}
        onClick={() => onFormat('ol')}
      >
        <ListOrdered size={16} />
      </button>
    </>
  )
}
