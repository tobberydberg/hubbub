import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Search, X, ZoomIn, ZoomOut } from 'lucide-react'
import {
  GlobalWorkerOptions,
  PasswordException,
  TextLayer,
  getDocument,
  type PDFDocumentProxy
} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { READ_LIMIT } from '@renderer/lib/preview-kind'
import { FileCard, NotShown, Spinner, useBytes, type ViewProps } from './parts'

// PDFs in the file viewer, with pdf.js: the pages one under the other (drawn as they come into view), a
// column of small pages to jump with, zoom, "Page n / N" and searching the text. The PDF is only drawn:
// its scripts never run (pdf.js runs none, and nothing of the PDF's own makes code), its forms and links
// aren't shown, and pdf.js reads it in a worker of its own. Bundled with the app: nothing is fetched.

GlobalWorkerOptions.workerSrc = workerUrl

const ZOOM_STEP = 1.25
const ZOOM_MIN = 0.25
const ZOOM_MAX = 5
const GAP = 16

/** The places found, by page (in the pages drawn), and the current one: marked in the window's styles */
const found = new Map<number, Range[]>()
let shownHit: { page: number; range: Range } | null = null

function paint(): void {
  if (!CSS.highlights) return
  const all = [...found.values()].flat()
  if (all.length) CSS.highlights.set('fv-find', new Highlight(...all))
  else CSS.highlights.delete('fv-find')
  if (shownHit) CSS.highlights.set('fv-find-current', new Highlight(shownHit.range))
  else CSS.highlights.delete('fv-find-current')
}

/** The current place found brought into view, in the middle of its page's part of the window */
function span(r: Range): void {
  const el = (r.startContainer.parentElement as HTMLElement | null)?.closest('.fv-pdf-pages')
  if (!el) return
  const box = r.getBoundingClientRect()
  const view = el.getBoundingClientRect()
  if (box.top < view.top || box.bottom > view.bottom) el.scrollTop += box.top - view.top - view.height / 3
}

/** Every page's size at 100 % (the first page's until a page is read) */
type Sizes = { w: number; h: number }[]

export default function PdfView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.pdf)
  const [doc, setDoc] = useState<PDFDocumentProxy | Error | 'password' | null>(null)
  useEffect(() => {
    if (bytes.state !== 'ready') return
    setDoc(null)
    // A copy: pdf.js takes the bytes over (to its worker), and they're kept for stepping back
    const task = getDocument({
      data: bytes.data.slice(),
      enableXfa: false,
      disableWorkerRendering: true,
      useSystemFonts: true,
      stopAtErrors: false
    })
    let current = true
    task.promise.then(
      (d) => current && setDoc(d),
      (err: unknown) =>
        current &&
        setDoc(
          err instanceof PasswordException ? 'password' : err instanceof Error ? err : new Error(String(err))
        )
    )
    return () => {
      current = false
      void task.destroy()
    }
  }, [bytes])
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (doc === 'password')
    return <FileCard item={props.item} kind={props.kind} note={t('preview.pdfPassword')} />
  if (doc instanceof Error) return <NotShown {...props} bytes={{ state: 'error', error: doc.message }} />
  if (!doc) return <Spinner />
  return <Document doc={doc} register={props.register} />
}

function Document({ doc, register }: { doc: PDFDocumentProxy; register: ViewProps['register'] }) {
  const { t } = useTranslation(['files', 'modals'])
  const scroller = useRef<HTMLDivElement>(null)
  const thumbs = useRef<HTMLDivElement>(null)
  const count = doc.numPages
  const [sizes, setSizes] = useState<Sizes | null>(null)
  const [width, setWidth] = useState(0)
  /** null: as wide as the window lets it */
  const [zoom, setZoom] = useState<number | null>(null)
  const [page, setPage] = useState(1)

  useEffect(() => {
    let current = true
    void doc.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 })
      if (current) setSizes(Array.from({ length: count }, () => ({ w: v.width, h: v.height })))
    })
    return () => {
      current = false
    }
  }, [doc, count])
  const sized = useCallback((n: number, w: number, h: number) => {
    setSizes((s) =>
      s && (s[n - 1].w !== w || s[n - 1].h !== h) ? s.map((x, i) => (i === n - 1 ? { w, h } : x)) : s
    )
  }, [])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = (): void => setWidth(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [sizes])

  const first = sizes?.[0]
  const fit = first && width ? Math.max(ZOOM_MIN, Math.min(1.25, (width - 2 * GAP) / first.w)) : 1
  const scale = zoom ?? fit
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  const [query, setQuery] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const findInput = useRef<HTMLInputElement>(null)
  const showFind = useCallback(() => {
    setFindOpen(true)
    requestAnimationFrame(() => {
      findInput.current?.focus()
      findInput.current?.select()
    })
  }, [])

  useEffect(
    () =>
      register({
        zoom: (how) =>
          setZoom(
            how === 'fit'
              ? null
              : how === 'actual'
                ? 1
                : Math.min(
                    ZOOM_MAX,
                    Math.max(ZOOM_MIN, scaleRef.current * (how === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP))
                  )
          ),
        find: showFind,
        scroller: () => scroller.current
      }),
    [register, showFind]
  )

  const goTo = (n: number): void => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${n}"]`)
    if (el && scroller.current) scroller.current.scrollTop = el.offsetTop - GAP
  }

  // The page in the middle of the view is the one shown
  const onScroll = (): void => {
    const el = scroller.current
    if (!el) return
    const mid = el.scrollTop + el.clientHeight / 3
    let n = 1
    for (const p of el.querySelectorAll<HTMLElement>('[data-page]')) {
      if (p.offsetTop <= mid) n = Number(p.dataset.page)
      else break
    }
    setPage(n)
  }
  useEffect(() => {
    const t = thumbs.current?.querySelector<HTMLElement>(`[data-thumb="${page}"]`)
    t?.scrollIntoView({ block: 'nearest' })
  }, [page])

  // Searching: where the words are, from each page's text (read once), page by page
  const texts = useRef<Map<number, string>>(new Map())
  const [hits, setHits] = useState<{ page: number; nth: number }[]>([])
  const [hit, setHit] = useState(0)
  useEffect(() => {
    const q = query.trim().toLowerCase()
    if (!q || !findOpen) {
      setHits([])
      return
    }
    let current = true
    const timer = setTimeout(() => {
      void (async () => {
        const found: { page: number; nth: number }[] = []
        for (let n = 1; n <= count && current; n++) {
          let text = texts.current.get(n)
          if (text === undefined) {
            const content = await (await doc.getPage(n)).getTextContent()
            text = content.items.map((i) => ('str' in i ? i.str : '')).join('')
            texts.current.set(n, text.toLowerCase())
            text = text.toLowerCase()
          }
          let nth = 0
          for (
            let at = text.indexOf(q);
            at !== -1 && found.length < 5000;
            at = text.indexOf(q, at + q.length)
          )
            found.push({ page: n, nth: nth++ })
        }
        if (!current) return
        setHits(found)
        setHit(0)
        if (found[0]) goTo(found[0].page)
      })()
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query, findOpen, doc, count])
  const step = (by: number): void => {
    if (!hits.length) return
    const next = (hit + by + hits.length) % hits.length
    setHit(next)
    goTo(hits[next].page)
  }
  const current = hits[hit] ?? null
  const q = findOpen ? query.trim().toLowerCase() : ''

  if (!sizes) return <Spinner />
  return (
    <div className="fv-pdf">
      <div className="fv-pdf-thumbs" ref={thumbs} aria-label={t('preview.pages')}>
        {sizes.map((s, i) => (
          <button
            key={i}
            data-thumb={i + 1}
            className={`fv-pdf-thumb${page === i + 1 ? ' current' : ''}`}
            title={t('preview.pageOf', { n: i + 1, count })}
            onClick={() => goTo(i + 1)}
          >
            <PdfPage doc={doc} n={i + 1} scale={72 / s.w} root={thumbs} thumb />
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
      <div className="fv-pdf-pages" ref={scroller} onScroll={onScroll} tabIndex={-1}>
        {sizes.map((s, i) => (
          <PdfPage
            key={i}
            doc={doc}
            n={i + 1}
            scale={scale}
            size={s}
            root={scroller}
            onSize={sized}
            query={q}
            current={current?.page === i + 1 ? current.nth : -1}
          />
        ))}
      </div>
      <div className="fv-pdf-tools">
        <button className="icon-btn" title={t('preview.find')} onClick={showFind}>
          <Search size={18} />
        </button>
        <button
          className="icon-btn"
          title={t('modals:imageViewer.zoomIn')}
          onClick={() => setZoom(Math.min(ZOOM_MAX, scale * ZOOM_STEP))}
        >
          <ZoomIn size={18} />
        </button>
        <button
          className="icon-btn"
          title={t('modals:imageViewer.zoomOut')}
          onClick={() => setZoom(Math.max(ZOOM_MIN, scale / ZOOM_STEP))}
        >
          <ZoomOut size={18} />
        </button>
        <button className="iv-zoom" title={t('modals:imageViewer.fit')} onClick={() => setZoom(null)}>
          {Math.round(scale * 100)}%
        </button>
        <span className="fv-pdf-page">{t('preview.pageOf', { n: page, count })}</span>
      </div>
      {findOpen && (
        <div className="fv-find fv-pdf-find" role="search">
          <input
            ref={findInput}
            className="input"
            placeholder={t('preview.findPlaceholder')}
            aria-label={t('preview.find')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                step(e.shiftKey ? -1 : 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setFindOpen(false)
                setQuery('')
                scroller.current?.focus()
              }
            }}
          />
          <span className="fv-find-count" aria-live="polite">
            {query.trim()
              ? hits.length
                ? t('preview.findCount', { n: hit + 1, count: hits.length })
                : t('preview.findNone')
              : ''}
          </span>
          <button className="icon-btn small" title={t('preview.findPrevious')} onClick={() => step(-1)}>
            <ChevronUp size={16} />
          </button>
          <button className="icon-btn small" title={t('preview.findNext')} onClick={() => step(1)}>
            <ChevronDown size={16} />
          </button>
          <button
            className="icon-btn small"
            title={t('preview.findClose')}
            onClick={() => {
              setFindOpen(false)
              setQuery('')
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * One page, drawn when it comes near the view (and again at another zoom); with its text over it (for
 * selecting and searching), unless it's a small page in the column
 */
function PdfPage({
  doc,
  n,
  scale,
  size,
  root,
  onSize,
  thumb,
  query = '',
  current = -1
}: {
  doc: PDFDocumentProxy
  n: number
  scale: number
  size?: { w: number; h: number }
  root: React.RefObject<HTMLDivElement | null>
  onSize?: (n: number, w: number, h: number) => void
  thumb?: boolean
  query?: string
  /** Which of the page's places found is the current one (-1: none) */
  current?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const textBox = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [own, setOwn] = useState<{ w: number; h: number } | null>(null)
  const [textReady, setTextReady] = useState(0)
  const dims = own ?? size ?? { w: 612, h: 792 }

  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      root: root.current,
      rootMargin: thumb ? '200px' : '800px'
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [root, thumb])

  useEffect(() => {
    if (!near) return
    let cancelled = false
    let task: { cancel: () => void } | null = null
    let layer: TextLayer | null = null
    void (async () => {
      const page = await doc.getPage(n)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      setOwn({ w: base.width, h: base.height })
      onSize?.(n, base.width, base.height)
      const viewport = page.getViewport({ scale })
      const c = canvas.current
      if (!c) return
      const ratio = Math.min(window.devicePixelRatio || 1, 3)
      c.width = Math.floor(viewport.width * ratio)
      c.height = Math.floor(viewport.height * ratio)
      const render = page.render({
        canvas: c,
        viewport,
        transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        annotationMode: thumb ? 0 : undefined
      })
      task = render
      await render.promise.catch(() => undefined)
      if (cancelled || thumb || !textBox.current) return
      textBox.current.replaceChildren()
      layer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: textBox.current,
        viewport
      })
      await layer.render().catch(() => undefined)
      if (!cancelled) setTextReady((v) => v + 1)
    })()
    return () => {
      cancelled = true
      task?.cancel()
      layer?.cancel()
    }
  }, [near, doc, n, scale, thumb, onSize])

  // The places found on this page, marked in its text (without changing it)
  useLayoutEffect(() => {
    const el = textBox.current
    if (!el || thumb) return
    const ranges: Range[] = []
    if (query)
      for (const span of el.querySelectorAll('span')) {
        const node = span.firstChild
        if (!node || node.nodeType !== Node.TEXT_NODE) continue
        const text = (node.nodeValue ?? '').toLowerCase()
        for (let at = text.indexOf(query); at !== -1; at = text.indexOf(query, at + query.length)) {
          const r = document.createRange()
          r.setStart(node, at)
          r.setEnd(node, at + query.length)
          ranges.push(r)
        }
      }
    found.set(n, ranges)
    if (current >= 0 && ranges[current]) {
      shownHit = { page: n, range: ranges[current] }
      span(ranges[current])
    } else if (shownHit?.page === n) shownHit = null
    paint()
    return () => {
      found.delete(n)
      if (shownHit?.page === n) shownHit = null
      paint()
    }
  }, [query, current, textReady, n, thumb])

  const w = dims.w * scale
  const h = dims.h * scale
  return (
    <div
      ref={box}
      data-page={thumb ? undefined : n}
      className={thumb ? 'fv-pdf-thumb-page' : 'fv-pdf-page-box'}
      style={{ width: w, height: h, ['--total-scale-factor' as string]: scale }}
    >
      <canvas ref={canvas} style={{ width: w, height: h }} />
      {!thumb && <div ref={textBox} className="textLayer" />}
    </div>
  )
}
