import type React from 'react'
import { useApp } from '@renderer/store/app'
import { tabbables } from './focus'

// For the keyboard and screen readers, across the window: F6 to go from one part of the window to the next,
// what's said aloud when something happens (a toast, a new message), and the arrow keys in a list.

/** The parts of the window, in order: the header, the servers, the sidebar, the middle, the right panel */
export const REGIONS = '.global-header, .server-rail, .sidebar, main, .rhs'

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
  const list = tabbables(region)
  const chosen = list.find((el) =>
    el.matches('[aria-current]:not([aria-current="false"]), .active, .selected')
  )
  if (chosen ?? list[0]) return (chosen ?? list[0])!
  if (!region.hasAttribute('tabindex')) region.tabIndex = -1
  return region
}

/** The next (or previous) part of the window from where the focus is, round */
export function nextRegion(doc: Document, back: boolean): HTMLElement | null {
  // In the order of REGIONS (as they show), not as they come in the page
  const regions = REGIONS.split(',')
    .flatMap((part) => [...doc.querySelectorAll<HTMLElement>(part.trim())])
    .filter(
      (el) =>
        !el.parentElement?.closest(REGIONS) &&
        (typeof el.checkVisibility !== 'function' || el.checkVisibility())
    )
  if (!regions.length) return null
  const here = regions.findIndex((el) => el.contains(doc.activeElement))
  const i =
    here < 0 ? (back ? regions.length - 1 : 0) : (here + (back ? -1 : 1) + regions.length) % regions.length
  return regions[i]
}

let installed = false

/** F6 and Shift+F6 go round the parts of the window; toasts are said aloud. Once, at start. */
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
