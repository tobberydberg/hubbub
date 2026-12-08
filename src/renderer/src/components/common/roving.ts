import { useEffect, useRef, useState } from 'react'
import type React from 'react'

// A list the keyboard walks as one stop: Tab reaches it once (on the open or chosen row, else the one last
// left), the arrow keys go from row to row, Home and End to the ends, typing a name's first letters to the
// row with it, Enter and Space do what a click does. The rows needn't be controls of their own.

export interface RovingOptions {
  /** The rows, as a selector inside the list */
  item: string
  /** The row that is the list's Tab stop while the focus is elsewhere: the open or chosen one */
  current?: string
  /** Where a row's name is (a selector inside the row), for typing its first letters; no typing without it */
  name?: string
  /** A grid of tiles: ← → go along, ↑ ↓ a row of tiles up or down */
  grid?: boolean
  /** Leave ↑ ↓ to others (Notes' and Tasks' own keys, which open the next one too) */
  noArrows?: boolean
  /** When the current row changes while the focus is in the list, the focus goes along */
  follow?: boolean
  /** A key on a row, before the list's own: true when it's handled */
  onKey?: (e: React.KeyboardEvent<HTMLElement>, row: HTMLElement) => boolean
  /** After the keys moved the focus to `row` */
  onMove?: (row: HTMLElement, e: React.KeyboardEvent<HTMLElement>) => void
}

const shown = (el: HTMLElement): boolean => typeof el.checkVisibility !== 'function' || el.checkVisibility()

/** The rows of `root`, in order, that show */
export const rowsOf = (root: Element, item: string): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(item)].filter(shown)

/** Typing in a field: the keys are its own */
export const isField = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null
  return !!e && (e.matches?.('input, textarea, select') || e.isContentEditable)
}

/**
 * Makes one row the list's Tab stop (tabindex 0) and the others reachable only by the keys (-1): the row
 * with the focus, else `remembered` (the one last left) while it's still there, else the current, else the
 * first. Returns the stop.
 */
export function syncTabStops(
  root: Element,
  opts: Pick<RovingOptions, 'item' | 'current'>,
  remembered: HTMLElement | null = null
): HTMLElement | null {
  const rows = rowsOf(root, opts.item)
  const active = root.ownerDocument.activeElement
  const stop =
    rows.find((r) => r === active || r.contains(active)) ??
    (remembered && rows.includes(remembered) ? remembered : undefined) ??
    (opts.current ? rows.find((r) => r.matches(opts.current!)) : undefined) ??
    rows[0] ??
    null
  for (const r of rows) {
    const want = r === stop ? '0' : '-1'
    if (r.getAttribute('tabindex') !== want) r.setAttribute('tabindex', want)
  }
  return stop
}

/** Letters typed lately, for going to a row by its name */
export interface Typed {
  text: string
  at: number
}

/** The row a name typed so far goes to: one letter (again) goes on to the next with it, more to the first */
export function rowByName(
  rows: HTMLElement[],
  at: number,
  typed: string,
  nameOf: (el: HTMLElement) => string
): HTMLElement | undefined {
  const from = (i: number): HTMLElement[] => [...rows.slice(i), ...rows.slice(0, i)]
  const same = [...typed].every((c) => c === typed[0])
  return same
    ? from(at + 1).find((el) => nameOf(el).startsWith(typed[0]))
    : from(Math.max(at, 0)).find((el) => nameOf(el).startsWith(typed))
}

/** How many tiles there are in a row of a grid: those as high up as the first */
const perRow = (rows: HTMLElement[]): number => {
  const top = rows[0]?.offsetTop
  const n = rows.findIndex((r) => r.offsetTop !== top)
  return n < 0 ? rows.length : Math.max(1, n)
}

/** The list's keys, on a key pressed in it (on a row or a control inside one). Moves the focus. */
export function rovingKey(
  e: React.KeyboardEvent<HTMLElement>,
  root: HTMLElement,
  opts: RovingOptions,
  typed: Typed
): void {
  if (e.defaultPrevented || isField(e.target)) return
  const rows = rowsOf(root, opts.item)
  const target = e.target as HTMLElement
  const at = rows.findIndex((r) => r === target || r.contains(target))
  const row = rows[at]
  if (row && opts.onKey?.(e, row)) return
  const plain = !e.altKey && !e.metaKey && !e.ctrlKey
  const go = (i: number): void => {
    const next = rows[Math.min(rows.length - 1, Math.max(0, i))]
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    for (const r of rows) r.setAttribute('tabindex', r === next ? '0' : '-1')
    next.focus()
    next.scrollIntoView?.({ block: 'nearest' })
    opts.onMove?.(next, e)
  }
  const across = opts.grid ? perRow(rows) : 1
  // ⌘ or Ctrl with the arrows only moves the focus (a list that chooses rows as you go uses that)
  const arrows = !e.altKey && !(opts.noArrows && plain)
  switch (e.key) {
    case 'ArrowDown':
      if (arrows) go(at < 0 ? 0 : at + across)
      return
    case 'ArrowUp':
      if (arrows) go(at < 0 ? rows.length - 1 : at - across)
      return
    case 'ArrowRight':
      if (opts.grid && !e.altKey) go(at + 1)
      return
    case 'ArrowLeft':
      if (opts.grid && !e.altKey) go(at - 1)
      return
    case 'Home':
      if (plain && (at < 0 || row === target)) go(0)
      return
    case 'End':
      if (plain && (at < 0 || row === target)) go(rows.length - 1)
      return
    case 'Enter':
    case ' ':
      // A row that isn't a button of its own does what a click on it does
      if (row === target && plain && !e.shiftKey && !target.matches('button, a[href], input')) {
        e.preventDefault()
        target.click()
      }
      return
  }
  if (opts.name && plain && e.key.length === 1 && e.key !== ' ') {
    const now = Date.now()
    typed.text = (now - typed.at < 700 ? typed.text : '') + e.key.toLowerCase()
    typed.at = now
    const nameOf = (el: HTMLElement): string =>
      ((el.querySelector(opts.name!) ?? el).textContent ?? '').trim().toLowerCase()
    const hit = rowByName(rows, at, typed.text, nameOf)
    if (hit) go(rows.indexOf(hit))
  }
}

/**
 * The keys of a list walked as one Tab stop (see the top). Spread the result (a ref and the keys) on the
 * list's element. The Tab stop is kept right as rows come and go and the current one changes.
 */
export function useRovingList(opts: RovingOptions): {
  ref: (el: HTMLElement | null) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void
} {
  const options = useRef(opts)
  options.current = opts
  const typed = useRef<Typed>({ text: '', at: 0 })
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!root) return
    let remembered: HTMLElement | null = null
    let current: HTMLElement | null = null
    let frame = 0
    // The focus was in the list and hasn't left on its own: when its row goes (a folder opened, the list
    // reloaded), it comes back to the list's new rows instead of being lost on the page
    let inside = false
    let lostAt = 0
    const sync = (): void => {
      frame = 0
      const o = options.current
      const now = o.current ? (rowsOf(root, o.item).find((r) => r.matches(o.current!)) ?? null) : null
      const doc = root.ownerDocument
      // The open one changed while the keyboard was in the list (J and K in Notes): the focus goes along
      if (
        o.follow &&
        now &&
        now !== current &&
        root.contains(doc.activeElement) &&
        now !== doc.activeElement
      ) {
        remembered = now
        now.focus({ preventScroll: true })
      }
      current = now
      remembered = syncTabStops(root, o, remembered)
      if (inside && doc.activeElement === doc.body) {
        lostAt ||= Date.now()
        if (remembered && Date.now() - lostAt < 5000) remembered.focus({ preventScroll: true })
      } else lostAt = 0
    }
    const later = (): void => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    sync()
    const observer = new MutationObserver(later)
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
    const onFocus = (e: FocusEvent): void => {
      const row = rowsOf(root, options.current.item).find((r) => r.contains(e.target as Node))
      if (row) remembered = row
      inside = true
      later()
    }
    // Left on its own (a click or Tab elsewhere), not with a row taken away while it had the focus
    const onBlur = (e: FocusEvent): void => {
      const el = e.target as Node
      queueMicrotask(() => {
        if (el.isConnected && !root.contains(root.ownerDocument.activeElement)) inside = false
      })
    }
    root.addEventListener('focusin', onFocus)
    root.addEventListener('focusout', onBlur)
    return () => {
      observer.disconnect()
      root.removeEventListener('focusin', onFocus)
      root.removeEventListener('focusout', onBlur)
      cancelAnimationFrame(frame)
    }
  }, [root])
  return {
    ref: setRoot,
    onKeyDown: (e) => {
      if (root) rovingKey(e, root, options.current, typed.current)
    }
  }
}
