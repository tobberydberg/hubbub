import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { applyMarkdown, docMarkdown } from '@renderer/lib/collab/ydoc'
import type { TextSession } from '@renderer/sync/text-session'

// A note's Markdown itself, to write in, in step with the note written together: what's typed here goes
// into the shared document as a change to only what differs (a word typed changes that word), so what
// others write meanwhile stays, and what they write shows here as it comes, the cursor kept in place.

/** Changes typed here (not shown again here as they come back) */
const RAW = 'raw-markdown'

/** Where a position in a text is after the text changed (only the part between what's alike changed) */
export function movedPosition(before: string, after: string, pos: number): number {
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before[start] === after[start]) start++
  let end = 0
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  if (pos <= start) return pos
  if (pos >= before.length - end) return pos + after.length - before.length
  return Math.min(pos, after.length - end)
}

export function RawMarkdown({
  session,
  readOnly,
  className
}: {
  session: TextSession
  readOnly?: boolean
  className?: string
}) {
  const { t } = useTranslation('notes')
  const doc = session.doc
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => docMarkdown(doc))
  const typed = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flushRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    /** What's typed, into the shared document */
    const flush = (): void => {
      clearTimeout(timer.current)
      const t = typed.current
      typed.current = null
      if (t !== null && t !== docMarkdown(doc)) applyMarkdown(doc, t, RAW)
    }
    const show = (): void => {
      const el = box.current
      const next = docMarkdown(doc)
      if (!el || el.value === next) return
      const { selectionStart, selectionEnd, value } = el
      setText(next)
      requestAnimationFrame(() => {
        if (document.activeElement !== el) return
        el.setSelectionRange(
          movedPosition(value, next, selectionStart),
          movedPosition(value, next, selectionEnd)
        )
      })
    }
    const onUpdate = (_u: Uint8Array, origin: unknown): void => {
      if (origin === RAW) return
      // Others wrote: what's typed here goes in first, then theirs shows
      queueMicrotask(() => {
        flush()
        show()
      })
    }
    setText(docMarkdown(doc))
    doc.on('update', onUpdate)
    flushRef.current = flush
    return () => {
      doc.off('update', onUpdate)
      flush()
    }
  }, [doc])

  return (
    <textarea
      ref={box}
      className={`note-markdown${className ? ` ${className}` : ''}`}
      value={text}
      readOnly={readOnly}
      spellCheck
      aria-label={t('editor.markdown')}
      onChange={(e) => {
        setText(e.target.value)
        typed.current = e.target.value
        clearTimeout(timer.current)
        timer.current = setTimeout(() => flushRef.current(), 400)
      }}
      onBlur={() => flushRef.current()}
    />
  )
}
