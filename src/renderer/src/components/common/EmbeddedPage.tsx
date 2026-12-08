import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { EmbedTheme } from '@shared/ipc'
import { leavePage } from './a11y'

// Room in the layout for a page of the server (a whiteboard, an office document, a meeting's notes in
// Nextcloud Text), which the app shows there as a view of its own over the window: the main one, or the
// popped-out call's when the room is in it. It follows the room as the layout changes or scrolls. While one
// of the app's dialogs, menus or call alerts is over it, a still image of the page takes its place, under
// them (the page itself would hide them); it ends above a notice. In a scrolling part it keeps to what's in
// view. Several can be open at once. It can be shown in light or dark colors, whatever the server's theme.
// For the keyboard the room is a stop of its own (F6 or Tab to it) that hands the keys to the page; F6 and
// Shift+F6 in the page come back to the app.

const OVERLAYS = '.modal-backdrop, .menu, .popover, .incoming-call, .EmojiPickerReact'

const overlaps = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The part of an element in view: within the scrolling part around it, when there is one */
function visible(el: HTMLElement, clipTo?: string): DOMRect {
  const r = el.getBoundingClientRect()
  const outer = clipTo ? el.closest(clipTo)?.getBoundingClientRect() : undefined
  if (!outer) return r
  const top = Math.max(r.top, outer.top)
  const bottom = Math.min(r.bottom, outer.bottom)
  return new DOMRect(r.left, top, r.width, Math.max(0, bottom - top))
}

let pages = 0

export function EmbeddedPage({
  id,
  accountId,
  url,
  className,
  clipTo,
  onError,
  onClose,
  theme
}: {
  /** To reload it by (window.hubbub.embed.reload); each page gets one of its own otherwise */
  id?: string
  accountId: string
  url: string
  className?: string
  /** The scrolling part it's in (a selector of an element around it): the page keeps to what's in view */
  clipTo?: string
  /** The page couldn't be loaded */
  onError?: (message: string) => void
  /** The page closed itself (an editor's own close button) */
  onClose?: () => void
  /** Light or dark, whatever the user chose on the server (none: as chosen there) */
  theme?: EmbedTheme
}) {
  const { t } = useTranslation()
  const room = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  /** The page as it was, shown in its place while something of the app is over it */
  const [still, setStill] = useState<string | null>(null)
  const [ownId] = useState(() => `page-${++pages}`)
  const pageId = id ?? ownId

  // Kept current, without showing the page again for it
  const closed = useRef(onClose)
  closed.current = onClose
  useEffect(() => window.hubbub.embed.onClosed((which) => which === pageId && closed.current?.()), [pageId])
  // F6 in the page: on to the app's next part
  useEffect(
    () =>
      window.hubbub.embed.onLeft((which, back) => {
        if (which === pageId && room.current) leavePage(room.current, back)
      }),
    [pageId]
  )

  // Shown in the colors asked for as it opens, and in others when they change
  const colors = useRef(theme)
  colors.current = theme
  const opened = useRef(false)
  useEffect(() => {
    if (theme && opened.current) void window.hubbub.embed.theme(pageId, theme)
  }, [pageId, theme])

  useEffect(() => {
    const el = room.current
    if (!el) return
    // The window the room is in: the main one, or the popped-out call's
    const doc = el.ownerDocument
    const win = doc.defaultView ?? window
    const where = doc === document ? 'main' : 'call'
    let shown = false
    let last = ''
    let frame = 0
    // Something of the app is over the page now; a still image of it is in its place; one is being taken
    let coveredNow = false
    let stillShown = false
    let taking = false
    const update = (): void => {
      win.cancelAnimationFrame(frame)
      frame = win.requestAnimationFrame(() => {
        const r = visible(el, clipTo)
        const covered = [...doc.querySelectorAll(OVERLAYS)].some((o) =>
          overlaps(o.getBoundingClientRect(), r)
        )
        coveredNow = covered
        // The page stays until its still image is there, then steps aside for what's over it
        if (covered && shown && !stillShown) {
          if (taking) return
          taking = true
          void window.hubbub.embed
            .snapshot(pageId)
            .catch(() => null)
            .then((image) => {
              taking = false
              if (!coveredNow) return
              stillShown = true
              setStill(image)
              update()
            })
          return
        }
        const uncovered = !covered && stillShown
        if (uncovered) stillShown = false
        // A notice (toast) at the bottom stays readable: the page ends above it for that moment
        const toast = doc.querySelector('.toast')?.getBoundingClientRect()
        const bottom = toast && overlaps(toast, r) ? Math.max(r.top, toast.top - 8) : r.bottom
        const bounds =
          covered || r.height < 40
            ? { x: 0, y: 0, width: 0, height: 0 }
            : { x: r.left, y: r.top, width: r.width, height: bottom - r.top }
        const key = JSON.stringify(bounds)
        if (key === last) return
        last = key
        if (shown) {
          const placed = window.hubbub.embed.place(pageId, bounds)
          // The page is back over its still image before that goes
          if (uncovered) void placed.finally(() => setStill(null))
          return
        }
        shown = true
        opened.current = true
        window.hubbub.embed
          .show(pageId, accountId, url, bounds, where, colors.current)
          .catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err)
            setError(message)
            onError?.(message)
          })
      })
    }
    // The observers of the room's own window, which may be the popped-out one
    const Resize = (win as typeof window).ResizeObserver ?? ResizeObserver
    const Mutation = (win as typeof window).MutationObserver ?? MutationObserver
    const resized = new Resize(update)
    resized.observe(el)
    const changed = new Mutation(update)
    changed.observe(doc.body, { childList: true, subtree: true })
    win.addEventListener('resize', update)
    doc.addEventListener('scroll', update, true)
    update()
    return () => {
      win.cancelAnimationFrame(frame)
      resized.disconnect()
      changed.disconnect()
      win.removeEventListener('resize', update)
      doc.removeEventListener('scroll', update, true)
      opened.current = false
      void window.hubbub.embed.close(pageId)
    }
    // Once for a page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, url, clipTo, pageId])

  return (
    <div
      ref={room}
      className={`embedded-page ${className ?? ''}`}
      tabIndex={0}
      role="group"
      aria-label={t('a11y.embeddedPage')}
      onFocus={(e) => {
        if (e.target !== e.currentTarget) return
        void window.hubbub.embed.focus(pageId)
        // The keys are the page's now; the window coming back to the front mustn't hand them over again
        e.currentTarget.blur()
      }}
    >
      {error ? <p className="embedded-error">{error}</p> : <div className="spinner" />}
      {still && <img className="embedded-still" src={still} alt="" draggable={false} />}
    </div>
  )
}
