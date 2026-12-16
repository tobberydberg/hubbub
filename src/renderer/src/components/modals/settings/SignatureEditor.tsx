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
import {
  SHOWN_WIDTH,
  cleanSignature,
  hasWebPictures,
  keepPicturesInside,
  webPictureSources,
  type KeptPicture
} from '@renderer/lib/mail-signatures'
import { escapeHtml } from '@renderer/lib/mail-compose'

// Writing a signature: bold, italic, underline, colour, size, links, pictures (from your computer, kept in
// the signature and sent inside the mail) and alignment; or its HTML, to paste a ready-made signature.
// What's written is cleaned (lib/mail-signatures.ts) before it's kept or shown. Pictures from the web in a
// signature pasted, or written in the HTML view, are fetched (by the main process) and kept inside it too;
// while that goes on the signature can't be changed, so nothing older is saved over it.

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

/**
 * A picture for a signature (a data: URL, `bytes` large): as it is when it's small, else made at most 600
 * pixels wide. Its size in pixels as it now is; null when it isn't a picture or is still too large
 */
async function fitPicture(src: string, type: string, bytes: number): Promise<KeptPicture | null> {
  const img = new Image()
  img.src = src
  await img.decode().catch(() => undefined)
  if (!img.naturalWidth) return null
  if (img.naturalWidth <= MAX_WIDTH && bytes <= MAX_BYTES)
    return { src, width: img.naturalWidth, height: img.naturalHeight }
  const scale = Math.min(1, MAX_WIDTH / img.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
  // A photo as JPEG, anything that may be see-through (a logo) as PNG
  const out = canvas.toDataURL(type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.88)
  if (out.length * 0.75 > MAX_BYTES) return null
  return { src: out, width: canvas.width, height: canvas.height, scaled: true }
}

/** A picture from the computer for a signature, made smaller as it needs */
async function signaturePicture(file: File): Promise<{ src: string; width: number } | null> {
  const pic = await fitPicture(await readAsDataUrl(file), file.type, file.size)
  return pic && { src: pic.src, width: Math.min(pic.width, SHOWN_WIDTH) }
}

/** A picture from the web, fetched by the main process and made smaller as one from the computer is */
async function fetchPicture(url: string): Promise<KeptPicture | null> {
  const { src } = await window.hubbub.mail.signaturePicture(url)
  const type = src?.match(/^data:(image\/[a-z]+);base64,/i)?.[1]
  return src && type ? fitPicture(src, type, Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4)) : null
}

const isHttps = (url: string): boolean => /^https:/i.test(url)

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
  /** Pictures from the web being fetched to keep inside */
  const [busy, setBusy] = useState(false)
  /** Pictures from the web that couldn't be fetched (not asked for again) */
  const [failed, setFailed] = useState<string[]>([])
  /** Pictures over http that couldn't be fetched, and so were left out (only https stays as a link) */
  const [dropped, setDropped] = useState(0)
  /** The signature shown, to tell whether it's still the one a fetch was for (null once closed) */
  const live = useRef<string | null>(id)
  const sourceNow = useRef<string | null>(null)
  sourceNow.current = source
  /** Where the cursor was in the signature, for the colour, size and link chosen outside it */
  const range = useRef<Range | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** A change made a moment ago, waiting to be kept (with the signature it's for) */
  const pending = useRef<(() => void) | null>(null)
  const latest = useRef(onChange)
  latest.current = onChange
  /** Keeps a change a moment later (typing on doesn't keep each letter) */
  const later = (fn: () => void, ms: number): void => {
    if (timer.current) clearTimeout(timer.current)
    pending.current = fn
    timer.current = setTimeout(() => {
      timer.current = null
      pending.current = null
      fn()
    }, ms)
  }
  /** What waits is kept now: Settings is closing, or another signature shows */
  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const fn = pending.current
    pending.current = null
    fn?.()
  }
  /** What waits is dropped: it's kept another way */
  const drop = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    pending.current = null
  }

  // A change typed just before another signature shows, or Settings closes, is kept (for the one it was
  // made in), not lost
  useEffect(() => () => flush(), [id])
  // Another signature, or back from the HTML: the editor starts with it
  useEffect(() => {
    if (editor.current && source === null) editor.current.innerHTML = cleanSignature(html)
    setCurrent(html)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, source === null])
  useEffect(() => {
    live.current = id
    setFailed([])
    setDropped(0)
  }, [id])
  useEffect(
    () => () => {
      live.current = null
    },
    []
  )

  /**
   * The signature's pictures from the web fetched and kept inside; null when another signature is shown
   * by then (or the editor was closed), and nothing is to be done with it. The signature can't be changed
   * meanwhile.
   */
  const keepInside = async (from: string): Promise<string | null> => {
    const forId = id
    drop()
    setBusy(true)
    setError(null)
    if (editor.current) editor.current.contentEditable = 'false'
    try {
      const r = await keepPicturesInside(from, fetchPicture, new Set(failed))
      if (live.current !== forId) return null
      setFailed((f) => [...new Set([...f, ...r.missed])])
      setDropped(r.missed.filter((url) => !isHttps(url)).length)
      return r.html
    } finally {
      if (editor.current) editor.current.contentEditable = 'true'
      setBusy(false)
    }
  }

  /** The HTML view's text with its pictures from the web kept inside, kept */
  const keepSource = async (value: string, then?: () => void): Promise<void> => {
    const next = webPictureSources(value).some((url) => !failed.includes(url))
      ? await keepInside(value)
      : value
    if (next === null || sourceNow.current !== value) return
    const clean = cleanSignature(next)
    setSource(next)
    setCurrent(clean)
    latest.current(clean)
    then?.()
  }

  const changed = (): void => {
    // As it is now, for the signature it is now (kept even if the editor is gone by then)
    const html = editor.current?.innerHTML ?? ''
    const keep = latest.current
    later(() => {
      const next = cleanSignature(html)
      setCurrent(next)
      keep(next)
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

  /** Pictures shown as links to the web because they couldn't be fetched */
  const missed = webPictureSources(source ?? current).filter((url) => isHttps(url) && failed.includes(url))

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
          disabled={busy}
          onClick={() => {
            if (source === null) {
              drop()
              const now = cleanSignature(editor.current?.innerHTML ?? '')
              setCurrent(now)
              latest.current(now)
              setSource(now)
            } else {
              // Back from the HTML: its pictures from the web kept inside first
              void keepSource(source, () => setSource(null))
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
            // Pasted as it looks, cleaned, with its pictures from the web kept inside
            const pasted = e.clipboardData.getData('text/html')
            if (!pasted) return
            e.preventDefault()
            if (busy) return
            const put = (html: string): void => {
              document.execCommand('insertHTML', false, cleanSignature(html))
              changed()
            }
            if (!webPictureSources(pasted).length) return put(pasted)
            keepRange()
            void keepInside(pasted).then((kept) => {
              if (kept === null) return
              restoreRange()
              put(kept)
            })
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
            readOnly={busy}
            onPaste={() => {
              // Once the pasted text is in, its pictures from the web are kept inside
              setTimeout(() => {
                const value = sourceNow.current
                if (value !== null && webPictureSources(value).length) void keepSource(value)
              })
            }}
            onChange={(e) => {
              const value = e.target.value
              setSource(value)
              const keep = latest.current
              later(() => {
                const next = cleanSignature(value)
                setCurrent(next)
                keep(next)
              }, 600)
            }}
          />
        </>
      )}
      {busy && (
        <p className="imap-note mail-sig-busy" role="status">
          <span className="spinner tiny" aria-hidden /> {t('mailRead.signatures.keepingPictures')}
        </p>
      )}
      {error && <p className="imap-status error">{error}</p>}
      {missed.length > 0 ? (
        <p className="imap-note">{t('mailRead.signatures.notKeptInside', { count: missed.length })}</p>
      ) : (
        hasWebPictures(source ?? current) && (
          <p className="imap-note">{t('mailRead.signatures.webPictures')}</p>
        )
      )}
      {dropped > 0 && (
        <p className="imap-note">{t('mailRead.signatures.notFetchedHttp', { count: dropped })}</p>
      )}
    </div>
  )
}
