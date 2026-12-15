import type React from 'react'
import { useApp } from '@renderer/store/app'
import { tabbables } from './focus'

// For the keyboard and screen readers, across the window: F6 to go from one part of the window to the next,
// what's said aloud when something happens (a toast, a new message), the arrow keys in a list, and the
// Menu key (or Shift+F10) for what a right-click opens.

/**
 * The parts of the window, in order: the header, the servers (the left bar, or the switcher above the sidebar),
 * the sidebar (and the dock under it), the middle, the right panel
 */
export const REGIONS = '.global-header, .server-rail, .side-switcher, .sidebar, .rail-dock, main, .rhs'
/** A page of the server in a part (a whiteboard, an office document): a stop of its own, after that part */
export const EMBEDDED = '.embedded-page[tabindex]'

let live: HTMLElement | null = null

/** Says something to a screen reader, politely (after what it is saying now) */
export function announce(text: string): void {
  if (!text.trim() || typeof document === 'undefined') return
  if (!live?.isConnected) {
    live = document.createElement('div')
    live.className = 'sr-only'
    live.setAttribute('role', 'status')
    live.setAttribute('aria-live', 'polite')
    document.body.appendChild(live)
  }
  const el = live
  // Emptied first, so the same words twice are said twice
  el.textContent = ''
  setTimeout(() => (el.textContent = text), 50)
}

/** Where F6 lands in a part: what's chosen there (the open conversation), else its first control, else itself */
function landing(region: HTMLElement): HTMLElement {
  if (region.matches(EMBEDDED)) return region
  // Not into a page of the server, which is a stop of its own
  const list = tabbables(region).filter((el) => !el.matches(EMBEDDED))
  const chosen = list.find((el) =>
    el.matches('[aria-current]:not([aria-current="false"]), .active, .selected')
  )
  if (chosen ?? list[0]) return (chosen ?? list[0])!
  if (!region.hasAttribute('tabindex')) region.tabIndex = -1
  return region
}

const showing = (el: HTMLElement): boolean => typeof el.checkVisibility !== 'function' || el.checkVisibility()

/** The next (or previous) part of the window from where the focus is (or `from`), round */
export function nextRegion(
  doc: Document,
  back: boolean,
  from: Element | null = doc.activeElement
): HTMLElement | null {
  // In the order of REGIONS (as they show), not as they come in the page; a part's pages of the server after it
  const regions = REGIONS.split(',')
    .flatMap((part) => [...doc.querySelectorAll<HTMLElement>(part.trim())])
    .filter((el) => !el.parentElement?.closest(REGIONS) && showing(el))
    .flatMap((el) => [el, ...[...el.querySelectorAll<HTMLElement>(EMBEDDED)].filter(showing)])
  if (!regions.length) return null
  // The innermost that has it: a page rather than the part it's in
  const here = regions.findLastIndex((el) => el.contains(from))
  const i =
    here < 0 ? (back ? regions.length - 1 : 0) : (here + (back ? -1 : 1) + regions.length) % regions.length
  return regions[i]
}

/** The keys for a context menu: the Menu key, and Shift+F10 (on every system, as on Windows) */
export const isMenuKey = (
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>
): boolean =>
  e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)

/** Where a menu opened from the keyboard shows: at the start of the element, a little inside it */
export function menuPoint(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect()
  const view = el.ownerDocument.defaultView
  const y = r.top + Math.min(r.height, 32)
  return {
    x: Math.max(0, r.left + Math.min(r.width / 2, 24)),
    y: Math.max(0, Math.min(y, (view?.innerHeight ?? y) - 8))
  }
}

/**
 * Opens the menu a right-click on `el` would open (or on the row it points at with aria-activedescendant),
 * at the element. A row with no right-click of its own opens the menu of its ⋯ button (marked
 * data-row-menu). Says whether it found one.
 */
export function openContextMenu(el: HTMLElement): boolean {
  const doc = el.ownerDocument
  const id = el.getAttribute('aria-activedescendant')
  const target = (id && doc.getElementById(id)) || el
  const { x, y } = menuPoint(target)
  const View = doc.defaultView?.MouseEvent ?? MouseEvent
  const click = new View('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 2
  })
  if (!target.dispatchEvent(click)) return true
  const button = target.querySelector<HTMLElement>('[data-row-menu]')
  button?.click()
  return !!button
}

/** When a context menu was last opened from the keys: the one the system then opens too is left out */
let keyedAt = 0

const isField = (el: Element): boolean =>
  el.matches('input, textarea, select') || (el as HTMLElement).isContentEditable

/** Opens the focused element's context menu on the Menu key or Shift+F10 */
function onMenuKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || !isMenuKey(e)) return
  const el = document.activeElement as HTMLElement | null
  // A field keeps the system's menu (cut, copy, paste, spelling); in a menu there's nothing more to open
  if (!el || el === document.body || isField(el) || el.closest('.menu, [role="menu"]')) return
  e.preventDefault()
  keyedAt = Date.now()
  openContextMenu(el)
}

/**
 * F6 pressed in a page of the server (`page`, its place in the window): the keyboard goes on to the next
 * (or previous) part, or to what comes after the page where there are no parts (the popped-out call)
 */
export function leavePage(page: HTMLElement, back: boolean): void {
  const doc = page.ownerDocument
  const region = nextRegion(doc, back, page)
  if (region && !region.isSameNode(page)) return landing(region).focus()
  const list = tabbables(doc.body).filter((el) => !el.isSameNode(page))
  const after = list.find((el) => page.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
  ;(back
    ? list.findLast((el) => el.compareDocumentPosition(page) & Node.DOCUMENT_POSITION_FOLLOWING)
    : after
  )?.focus()
}

/** Keys that mean nothing in a message's frame (no scripts run there) go on to the window around it */
const FRAME_KEYS = new Set([
  'Tab',
  'Enter',
  ' ',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End'
])

/**
 * Sends the keys pressed in a frame (a message's text) on to `frame` in the window, as if pressed there:
 * F6, the Menu key, Esc and a part's letters (Mail's R, J, K…) work with the focus on a link in the frame.
 * The keys that move in the frame (Tab, the arrows, Space, Enter) stay there, and so does copying.
 */
export function forwardKeys(doc: Document, frame: HTMLElement): void {
  doc.addEventListener('keydown', (e) => {
    if (FRAME_KEYS.has(e.key) || ((e.metaKey || e.ctrlKey) && /^[acx]$/i.test(e.key))) return
    const View = frame.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent
    const copy = new View('keydown', {
      key: e.key,
      code: e.code,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      bubbles: true,
      cancelable: true
    })
    if (!frame.dispatchEvent(copy)) e.preventDefault()
  })
}

let installed = false

/**
 * F6 and Shift+F6 go round the parts of the window, the Menu key opens what a right-click would, toasts are
 * said aloud. Once, at start.
 */
export function installKeyboardAccess(): void {
  if (installed) return
  installed = true
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F6' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    // Not from inside a dialog: Tab goes round that
    if ((document.activeElement as HTMLElement | null)?.closest('[aria-modal="true"]')) return
    const region = nextRegion(document, e.shiftKey)
    if (!region) return
    e.preventDefault()
    landing(region).focus()
  })
  window.addEventListener('keydown', onMenuKey)
  // The Menu key also makes the system send a right-click of its own (on Windows, as the key comes up)
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (e.isTrusted && Date.now() - keyedAt < 800) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true
  )
  useApp.subscribe((s, before) => {
    if (s.toast && s.toast !== before.toast) announce(s.toast.text)
  })
}

/**
 * The arrow keys in a list whose items aren't controls of their own (the messages of a conversation): ↑ ↓
 * go to the item before or after, Home and End to the first and last. From the list itself, ↓ goes to the
 * first and ↑ to the last. Keys typed in a field inside an item stay with the field.
 */
export function listKeys(item: string) {
  return (e: React.KeyboardEvent<HTMLElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return
    const target = e.target as HTMLElement
    if (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable)
      return
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>(item)]
    if (!items.length) return
    const at = items.findIndex((el) => el === target || el.contains(target))
    // Inside an item, on one of its controls: those keys are the item's own business, but for ↑ ↓
    if (at >= 0 && items[at] !== target && (e.key === 'Home' || e.key === 'End')) return
    let next: number
    if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    else if (at < 0) next = e.key === 'ArrowDown' ? 0 : items.length - 1
    else next = Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))
    e.preventDefault()
    const el = items[next]
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1
    el.focus()
    el.scrollIntoView({ block: 'nearest' })
  }
}
