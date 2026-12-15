import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MarkdownIt from 'markdown-it'
import { codeLanguage, READ_LIMIT } from '@renderer/lib/preview-kind'
import { FindBar, NotShown, Spinner, decodeText, useBytes, useFind, type ViewProps } from './parts'

// Text in the file viewer: code and logs in a fixed-width font with line numbers, coloured for the common
// languages; Markdown formatted (no HTML of its own, links open in the browser), with a button for its
// plain text. ⌘F searches in it.

/** The most lines shown of a long file, and the most of a file coloured (larger ones stay plain) */
const MAX_LINES = 20_000
const MAX_COLOURED = 400 * 1024

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: false })
// Pictures only from inside the file (data:); one from elsewhere shows its description instead
const image = markdown.renderer.rules.image
markdown.renderer.rules.image = (tokens, i, options, env, self) => {
  const src = tokens[i].attrGet('src') ?? ''
  if (!/^data:image\//i.test(src)) return markdown.utils.escapeHtml(tokens[i].content)
  return image ? image(tokens, i, options, env, self) : self.renderToken(tokens, i, options)
}

/** Links in a shown document open in the browser (web and mail addresses only) */
export function openLinkOutside(e: React.MouseEvent): void {
  const a = (e.target as Element).closest?.('a[href]')
  if (!a) return
  e.preventDefault()
  const href = a.getAttribute('href') ?? ''
  if (/^(https?|mailto):/i.test(href)) void window.hubbub.app.openExternal(href)
}

export function TextView(props: ViewProps) {
  const bytes = useBytes(props.item, READ_LIMIT[props.kind])
  const text = useMemo(() => (bytes.state === 'ready' ? decodeText(bytes.data) : null), [bytes])
  if (bytes.state === 'loading') return <Spinner />
  if (text === null) return <NotShown item={props.item} kind={props.kind} bytes={bytes} />
  return props.kind === 'markdown' ? <Markdown {...props} text={text} /> : <Code {...props} text={text} />
}

function Markdown({ register, text, item, kind }: ViewProps & { text: string }) {
  const { t } = useTranslation('files')
  const [plain, setPlain] = useState(false)
  const html = useMemo(() => markdown.render(text), [text])
  const scroller = useRef<HTMLDivElement>(null)
  const find = useFind(scroller, plain)
  useEffect(() => register({ find: find.show, scroller: () => scroller.current }), [register, find.show])
  return (
    <div className="fv-doc-wrap">
      <div className="fv-doc-tools">
        <div className="segmented" role="group">
          <button className={plain ? '' : 'active'} aria-pressed={!plain} onClick={() => setPlain(false)}>
            {t('preview.formatted')}
          </button>
          <button className={plain ? 'active' : ''} aria-pressed={plain} onClick={() => setPlain(true)}>
            {t('preview.plainText')}
          </button>
        </div>
        <FindBar find={find} />
      </div>
      {plain ? (
        <Code item={item} kind={kind} register={() => undefined} text={text} scrollerRef={scroller} bare />
      ) : (
        <div className="fv-doc" ref={scroller} tabIndex={-1}>
          <div
            className="fv-markdown markdown"
            onClick={openLinkOutside}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      )}
    </div>
  )
}

function Code({
  item,
  register,
  text,
  scrollerRef,
  bare
}: ViewProps & {
  text: string
  /** Inside the Markdown view: its scroller and search */
  scrollerRef?: React.RefObject<HTMLDivElement | null>
  bare?: boolean
}) {
  const { t } = useTranslation('files')
  const own = useRef<HTMLDivElement>(null)
  const scroller = scrollerRef ?? own
  const { lines, cut } = useMemo(() => {
    const all = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
    return {
      lines: all.length > MAX_LINES ? all.slice(0, MAX_LINES) : all,
      cut: all.length > MAX_LINES ? all.length : 0
    }
  }, [text])
  const shown = useMemo(() => lines.join('\n'), [lines])
  const language = codeLanguage(item.name)
  const [coloured, setColoured] = useState<string | null>(null)
  useEffect(() => {
    setColoured(null)
    if (!language || shown.length > MAX_COLOURED) return
    let current = true
    void import('./highlight').then(({ highlight }) => {
      if (current) setColoured(highlight(shown, language))
    })
    return () => {
      current = false
    }
  }, [shown, language])
  const find = useFind(scroller, coloured)
  useEffect(() => {
    if (!bare) register({ find: find.show, scroller: () => scroller.current })
  }, [register, find.show, scroller, bare])
  const gutter = useMemo(() => lines.map((_, i) => i + 1).join('\n'), [lines])
  const body = (
    <div className="fv-code-scroll" ref={scroller} tabIndex={-1}>
      {cut > 0 && <div className="fv-note">{t('preview.linesCut', { shown: MAX_LINES, count: cut })}</div>}
      <div className="fv-code">
        <pre className="fv-gutter" aria-hidden>
          {gutter}
        </pre>
        {coloured !== null ? (
          <pre className="fv-lines hljs" dangerouslySetInnerHTML={{ __html: coloured }} />
        ) : (
          <pre className="fv-lines">{shown}</pre>
        )}
      </div>
    </div>
  )
  if (bare) return body
  return (
    <div className="fv-doc-wrap">
      <div className="fv-doc-tools">
        <span className="fv-doc-label">{language ? language : t('preview.text')}</span>
        <FindBar find={find} />
      </div>
      {body}
    </div>
  )
}
