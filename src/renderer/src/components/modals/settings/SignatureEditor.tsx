import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Image as ImageIcon,
  Italic,
  Link,
  Underline
} from 'lucide-react'
import { cleanSignature, hasWebPictures } from '@renderer/lib/mail-signatures'
import { escapeHtml } from '@renderer/lib/mail-compose'

// Writing a signature: bold, italic, underline, colour, size, links, pictures (from your computer, kept in
// the signature and sent inside the mail) and alignment; or its HTML, to paste a ready-made signature.
// What's written is cleaned (lib/mail-signatures.ts) before it's kept or shown.

/** At most this large, a picture is put in as it is; a larger one is made smaller first */
const MAX_WIDTH = 600
const MAX_BYTES = 1024 * 1024

const SIZES = [
  { value: '2', key: 'small' },
  { value: '3', key: 'normal' },
  { value: '5', key: 'large' },
  { value: '6', key: 'larger' }
] as const

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** A picture for a signature: as it is when it's small, else made at most 600 pixels wide */
async function signaturePicture(file: File): Promise<{ src: string; width: number } | null> {
  const src = await readAsDataUrl(file)
  const img = new Image()
  img.src = src
  await img.decode().catch(() => undefined)
  if (!img.naturalWidth) return null
  if (img.naturalWidth <= MAX_WIDTH && file.size <= MAX_BYTES)
    return { src, width: Math.min(img.naturalWidth, 300) }
  const scale = Math.min(1, MAX_WIDTH / img.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
  // A photo as JPEG, anything that may be see-through (a logo) as PNG
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const out = canvas.toDataURL(type, 0.88)
  if (out.length * 0.75 > MAX_BYTES) return null
  return { src: out, width: Math.min(canvas.width, 300) }
}

export function SignatureEditor({
  id,
  html,
  name,
  onChange
}: {
  /** Which signature: the editor starts over with another */
  id: string
  html: string
  name: string
  onChange: (html: string) => void
}) {
  const { t } = useTranslation('settings')
  const editor = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<string | null>(null)
  const [linking, setLinking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState(html)
  /** Where the cursor was in the signature, for the colour, size and link chosen outside it */
  const range = useRef<Range | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(onChange)
  latest.current = onChange

  // Another signature, or back from the HTML: the editor starts with it
  useEffect(() => {
    if (editor.current && source === null) editor.current.innerHTML = cleanSignature(html)
    setCurrent(html)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, source === null])
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const changed = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const next = cleanSignature(editor.current?.innerHTML ?? '')
      setCurrent(next)
      latest.current(next)
    }, 400)
  }

  const keepRange = (): void => {
    const sel = window.getSelection()
    if (sel?.rangeCount && editor.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0)
  }
  const restoreRange = (): void => {
    editor.current?.focus()
    const sel = window.getSelection()
    if (range.current && sel) {
      sel.removeAllRanges()
      sel.addRange(range.current)
    }
  }
  const command = (cmd: string, value?: string) => (): void => {
    restoreRange()
    document.execCommand(cmd, false, value)
    keepRange()
    changed()
  }

  const addPicture = async (file: File): Promise<void> => {
    setError(null)
    const pic = await signaturePicture(file).catch(() => null)
    if (!pic) return setError(t('mailRead.signatures.pictureTooBig'))
    restoreRange()
    document.execCommand(
      'insertHTML',
      false,
      `<img src="${pic.src}" alt="${escapeHtml(file.name.replace(/\.[^.]+$/, ''))}" width="${pic.width}">`
    )
    changed()
  }

  const addLink = (url: string): void => {
    const href = /^(https?:|mailto:|tel:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
    setLinking(null)
    if (!url.trim()) return
    restoreRange()
    const sel = window.getSelection()
    if (sel?.rangeCount && !sel.getRangeAt(0).collapsed) document.execCommand('createLink', false, href)
    else document.execCommand('insertHTML', false, `<a href="${escapeHtml(href)}">${escapeHtml(href)}</a>`)
    changed()
  }

  const tool = (title: string, icon: ReactNode, onClick: () => void, active = false) => (
    <button
      className={`icon-btn small${active ? ' active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active || undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  )

  return (
    <div className="mail-sig-editor">
      <div
        className="mail-sig-tools"
        role="toolbar"
        aria-label={t('mailRead.signatures.editorLabel', { name })}
      >
        {source === null && (
          <>
            {tool(t('mailRead.signatures.bold'), <Bold size={15} />, command('bold'))}
            {tool(t('mailRead.signatures.italic'), <Italic size={15} />, command('italic'))}
            {tool(t('mailRead.signatures.underline'), <Underline size={15} />, command('underline'))}
            <label className="mail-sig-colour" title={t('mailRead.signatures.colour')}>
              <span aria-hidden>A</span>
              <input
                type="color"
                aria-label={t('mailRead.signatures.colour')}
                onChange={(e) => command('foreColor', e.target.value)()}
              />
            </label>
            <select
              className="mail-sig-size"
              aria-label={t('mailRead.signatures.size')}
              title={t('mailRead.signatures.size')}
              value=""
              onMouseDown={keepRange}
              onChange={(e) => e.target.value && command('fontSize', e.target.value)()}
            >
              <option value="" disabled>
                {t('mailRead.signatures.size')}
              </option>
              {SIZES.map((s) => (
                <option key={s.value} value={s.value}>
                  {t(`mailRead.signatures.${s.key}`)}
                </option>
              ))}
            </select>
            {tool(t('mailRead.signatures.link'), <Link size={15} />, () => {
              keepRange()
              setLinking('')
            })}
            <label className="icon-btn small" title={t('mailRead.signatures.picture')}>
              <ImageIcon size={15} />
              <input
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                hidden
                aria-label={t('mailRead.signatures.picture')}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void addPicture(f)
                }}
              />
            </label>
            <span className="mail-compose-toolsep" />
            {tool(t('mailRead.signatures.alignLeft'), <AlignLeft size={15} />, command('justifyLeft'))}
            {tool(t('mailRead.signatures.alignCenter'), <AlignCenter size={15} />, command('justifyCenter'))}
            {tool(t('mailRead.signatures.alignRight'), <AlignRight size={15} />, command('justifyRight'))}
          </>
        )}
        <span className="mail-compose-spacer" />
        <button
          className={`btn btn-tertiary small mail-sig-html${source !== null ? ' active' : ''}`}
          title={t('mailRead.signatures.htmlTitle')}
          aria-pressed={source !== null}
          onClick={() => {
            if (source === null) {
              if (timer.current) clearTimeout(timer.current)
              const now = cleanSignature(editor.current?.innerHTML ?? '')
              setCurrent(now)
              latest.current(now)
              setSource(now)
            } else {
              const next = cleanSignature(source)
              latest.current(next)
              setCurrent(next)
              setSource(null)
            }
          }}
        >
          <Code size={14} /> {t('mailRead.signatures.html')}
        </button>
      </div>
      {linking !== null && (
        <form
          className="mail-sig-link"
          onSubmit={(e) => {
            e.preventDefault()
            addLink(linking)
          }}
        >
          <input
            className="input"
            autoFocus
            placeholder={t('mailRead.signatures.linkPlaceholder')}
            value={linking}
            onChange={(e) => setLinking(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setLinking(null)
              }
            }}
          />
          <button className="btn btn-primary small" type="submit">
            {t('mailRead.signatures.addLink')}
          </button>
        </form>
      )}
      {source === null ? (
        <div
          ref={editor}
          className="mail-sig-text"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          role="textbox"
          aria-multiline
          aria-label={t('mailRead.signatures.editorLabel', { name })}
          onInput={changed}
          onKeyUp={keepRange}
          onMouseUp={keepRange}
          onBlur={keepRange}
          onPaste={(e) => {
            // Pasted as it looks, cleaned
            const pasted = e.clipboardData.getData('text/html')
            if (!pasted) return
            e.preventDefault()
            document.execCommand('insertHTML', false, cleanSignature(pasted))
            changed()
          }}
        />
      ) : (
        <>
          <p className="imap-note">{t('mailRead.signatures.htmlHint')}</p>
          <textarea
            className="input mail-sig-source"
            spellCheck={false}
            rows={8}
            value={source}
            onChange={(e) => {
              const value = e.target.value
              setSource(value)
              if (timer.current) clearTimeout(timer.current)
              timer.current = setTimeout(() => {
                const next = cleanSignature(value)
                setCurrent(next)
                latest.current(next)
              }, 600)
            }}
          />
        </>
      )}
      {error && <p className="imap-status error">{error}</p>}
      {hasWebPictures(source ?? current) && (
        <p className="imap-note">{t('mailRead.signatures.webPictures')}</p>
      )}
    </div>
  )
}
