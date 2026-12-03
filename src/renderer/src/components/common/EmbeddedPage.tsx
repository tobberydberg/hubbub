import { useEffect, useRef, useState } from 'react'

// Room in the layout for a page of the server (a whiteboard, a meeting's notes in Nextcloud Text), which
// the app shows there as a view of its own over the window. It follows the room as the layout changes or
// scrolls, and steps aside while one of the app's dialogs, menus or call alerts is over it (and ends above
// a notice): the page would otherwise hide them. In a scrolling part it keeps to what's in view.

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

export function EmbeddedPage({
  accountId,
  url,
  className,
  clipTo,
  onError
}: {
  accountId: string
  url: string
  className?: string
  /** The scrolling part it's in (a selector of an element around it): the page keeps to what's in view */
  clipTo?: string
  /** The page couldn't be loaded */
  onError?: (message: string) => void
}) {
  const room = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const el = room.current
    if (!el) return
    let shown = false
    let last = ''
    let frame = 0
    const update = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = visible(el, clipTo)
        const covered = [...document.querySelectorAll(OVERLAYS)].some((o) =>
          overlaps(o.getBoundingClientRect(), r)
        )
        // A notice (toast) at the bottom stays readable: the page ends above it for that moment
        const toast = document.querySelector('.toast')?.getBoundingClientRect()
        const bottom = toast && overlaps(toast, r) ? Math.max(r.top, toast.top - 8) : r.bottom
        const bounds =
          covered || r.height < 40
            ? { x: 0, y: 0, width: 0, height: 0 }
            : { x: r.left, y: r.top, width: r.width, height: bottom - r.top }
        const key = JSON.stringify(bounds)
        if (key === last) return
        last = key
        if (shown) return void window.hubbub.embed.place(bounds)
        shown = true
        window.hubbub.embed.show(accountId, url, bounds).catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err)
          setError(message)
          onError?.(message)
        })
      })
    }
    const resized = new ResizeObserver(update)
    resized.observe(el)
    const changed = new MutationObserver(update)
    changed.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', update)
    document.addEventListener('scroll', update, true)
    update()
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
      changed.disconnect()
      window.removeEventListener('resize', update)
      document.removeEventListener('scroll', update, true)
      void window.hubbub.embed.close()
    }
    // Once for a page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, url, clipTo])

  return (
    <div ref={room} className={`embedded-page ${className ?? ''}`}>
      {error ? <p className="embedded-error">{error}</p> : <div className="spinner" />}
    </div>
  )
}
