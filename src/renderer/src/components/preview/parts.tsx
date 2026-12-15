import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Download, Laptop, X } from 'lucide-react'
import type { PreviewItem } from '@renderer/lib/preview'
import { badgeOf, type PreviewKind } from '@renderer/lib/preview-kind'
import { formatBytes } from '@renderer/lib/messages'
import { canDownload, downloadItem, openItemOutside, readItem } from '@renderer/sync/preview'

// What the file viewer's views share: the badge of a file's kind, reading a file, its text, the card for
// a file shown without a preview, and searching in what's shown (⌘F).

/** What a view of a file lets the viewer do with it, from the keyboard */
export interface ViewHandle {
  zoom?: (how: 'in' | 'out' | 'fit' | 'actual') => void
  playPause?: () => void
  seek?: (seconds: number) => void
  find?: () => void
  /** What ↑ ↓ and Page Up/Down scroll */
  scroller?: () => HTMLElement | null
}

export interface ViewProps {
  item: PreviewItem
  kind: PreviewKind
  /** Tells the viewer what this view does with keys (once it's ready) */
  register: (handle: ViewHandle) => void
  /** Opened from a folder in Files: where a zip is extracted to */
  folder?: string
}

export function Badge({ name, kind, big }: { name: string; kind: PreviewKind; big?: boolean }) {
  const b = badgeOf(name, kind)
  return (
    <span className={`fv-badge${big ? ' big' : ''}`} style={{ background: b.color }} aria-hidden>
      {b.label}
    </span>
  )
}

export type Bytes =
  | { state: 'loading' }
  | { state: 'ready'; data: Uint8Array }
  | { state: 'tooBig'; size: number }
  | { state: 'error'; error: string }

/** A file's bytes, read once for the view (up to `max`) */
export function useBytes(item: PreviewItem, max: number): Bytes {
  const [bytes, setBytes] = useState<Bytes>({ state: 'loading' })
  useEffect(() => {
    let current = true
    setBytes({ state: 'loading' })
    readItem(item, max).then(
      (r) =>
        current &&
        setBytes('data' in r ? { state: 'ready', data: r.data } : { state: 'tooBig', size: r.size }),
      (err: unknown) =>
        current &&
        setBytes({
          state: 'error',
          error: (err instanceof Error ? err.message : String(err)).replace(
            /^Error invoking remote method '[^']+': (Error: )?/,
            ''
          )
        })
    )
    return () => {
      current = false
    }
  }, [item, max])
  return bytes
}

/** A text file's text: UTF-8, else (when it isn't) Windows' Western encoding, as older files are written */
export function decodeText(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}

export function Spinner() {
  return (
    <div className="fv-center">
      <div className="spinner" />
    </div>
  )
}

/**
 * The card for a file shown without a preview: its kind, name and size, with Open on this computer and
 * Download (and what else the view gives it), and why, when there's a reason
 */
export function FileCard({
  item,
  kind,
  note,
  children
}: {
  item: PreviewItem
  kind: PreviewKind
  note?: string
  children?: ReactNode
}) {
  const { t } = useTranslation('files')
  const can = canDownload(item)
  return (
    <div className="fv-center">
      <div className="fv-card">
        <Badge name={item.name} kind={kind} big />
        <div className="fv-card-name">{item.name}</div>
        <div className="fv-card-meta">
          {[formatBytes(item.size), item.mime && item.mime !== 'application/octet-stream' ? item.mime : '']
            .filter(Boolean)
            .join(' · ')}
        </div>
        {note && <div className="fv-card-note">{note}</div>}
        <div className="fv-card-actions">
          {children}
          {can && (
            <button className="btn btn-primary" onClick={() => openItemOutside(item)}>
              <Laptop size={16} /> {t('preview.openOnComputer')}
            </button>
          )}
          {can && (
            <button className="btn btn-tertiary" onClick={() => void downloadItem(item)}>
              <Download size={16} /> {t('preview.download')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** The card for a file the view couldn't read: too large, or an error */
export function NotShown({ item, kind, bytes }: { item: PreviewItem; kind: PreviewKind; bytes: Bytes }) {
  const { t } = useTranslation('files')
  if (bytes.state === 'tooBig')
    return (
      <FileCard item={item} kind={kind} note={t('preview.tooLarge', { size: formatBytes(bytes.size) })} />
    )
  if (bytes.state === 'error')
    return <FileCard item={item} kind={kind} note={t('preview.cantShow', { error: bytes.error })} />
  return <Spinner />
}

const HIGHLIGHT = 'fv-find'
const CURRENT = 'fv-find-current'

/** Every place the words are found in the text under `root`, as ranges (case doesn't matter) */
function findRanges(root: HTMLElement, query: string): Range[] {
  const q = query.toLowerCase()
  if (!q) return []
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.nodeValue ?? '').toLowerCase()
    for (let at = text.indexOf(q); at !== -1 && ranges.length < 5000; at = text.indexOf(q, at + q.length)) {
      const r = document.createRange()
      r.setStart(node, at)
      r.setEnd(node, at + q.length)
      ranges.push(r)
    }
  }
  return ranges
}

function clearHighlights(): void {
  CSS.highlights?.delete(HIGHLIGHT)
  CSS.highlights?.delete(CURRENT)
}

/**
 * Searching in what a view shows: each place found highlighted (without changing the page), the current
 * one scrolled to. `version` changes when the text under `root` does.
 */
export function useFind(root: React.RefObject<HTMLElement | null>, version: unknown = 0) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [ranges, setRanges] = useState<Range[]>([])
  const [current, setCurrent] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = root.current
    if (!el || !open) {
      setRanges([])
      return
    }
    const timer = setTimeout(() => {
      const found = findRanges(el, query.trim())
      setRanges(found)
      setCurrent(0)
    }, 120)
    return () => clearTimeout(timer)
  }, [root, query, open, version])

  useLayoutEffect(() => {
    if (!CSS.highlights) return
    clearHighlights()
    if (!ranges.length) return
    CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges))
    const r = ranges[current]
    if (!r) return
    CSS.highlights.set(CURRENT, new Highlight(r))
    const box = r.getBoundingClientRect()
    const scroller = root.current
    if (!scroller) return
    const view = scroller.getBoundingClientRect()
    if (box.top < view.top + 40 || box.bottom > view.bottom - 40)
      scroller.scrollTop += box.top - view.top - view.height / 3
    if (box.left < view.left || box.right > view.right) scroller.scrollLeft += box.left - view.left - 40
  }, [ranges, current, root])

  useEffect(() => clearHighlights, [])

  const show = useCallback(() => {
    setOpen(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }, [])
  const step = (by: number): void => {
    if (ranges.length) setCurrent((c) => (c + by + ranges.length) % ranges.length)
  }
  const hide = (): void => {
    setOpen(false)
    setQuery('')
    root.current?.focus()
  }
  return { query, setQuery, open, show, hide, step, count: ranges.length, current, input }
}

/** The search box of a view (⌘F): Enter for the next place, ⇧Enter the one before, Esc closes it */
export function FindBar({ find }: { find: ReturnType<typeof useFind> }) {
  const { t } = useTranslation('files')
  if (!find.open) return null
  return (
    <div className="fv-find" role="search">
      <input
        ref={find.input}
        className="input"
        placeholder={t('preview.findPlaceholder')}
        aria-label={t('preview.find')}
        value={find.query}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            find.step(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            find.hide()
          }
        }}
      />
      <span className="fv-find-count" aria-live="polite">
        {find.query.trim()
          ? find.count
            ? t('preview.findCount', { n: find.current + 1, count: find.count })
            : t('preview.findNone')
          : ''}
      </span>
      <button className="icon-btn small" title={t('preview.findPrevious')} onClick={() => find.step(-1)}>
        <ChevronUp size={16} />
      </button>
      <button className="icon-btn small" title={t('preview.findNext')} onClick={() => find.step(1)}>
        <ChevronDown size={16} />
      </button>
      <button className="icon-btn small" title={t('preview.findClose')} onClick={find.hide}>
        <X size={16} />
      </button>
    </div>
  )
}
