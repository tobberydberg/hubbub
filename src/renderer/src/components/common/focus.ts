import { useEffect, useState } from 'react'

// Keyboard focus for the shared building blocks: what Tab can reach inside a dialog or a menu, keeping it
// there, and giving it back to what opened them when they close.

const TABBABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[tabindex]'
].join(',')

/** What Tab reaches inside `root`, in order: visible, enabled, not taken out with tabindex="-1" */
export function tabbables(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.closest('[inert], [hidden], [aria-hidden="true"]') &&
      // Shown (not display: none or hidden, also through a parent)
      (typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true }))
  )
}

/** Form fields a dialog may start in */
const FIELD =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"]'

/** The field to start in: the first one in `root`, or null when there's none */
export function firstField(root: Element): HTMLElement | null {
  return tabbables(root).find((el) => el.matches(FIELD)) ?? null
}

/**
 * Keeps Tab and Shift+Tab inside `root`: from the last element back to the first, and the other way.
 * Returns true when it moved the focus (the event is then handled).
 */
export function trapTab(e: KeyboardEvent | React.KeyboardEvent, root: Element): boolean {
  if (e.key !== 'Tab') return false
  const list = tabbables(root)
  const doc = root.ownerDocument
  const active = doc.activeElement as HTMLElement | null
  if (!list.length) {
    e.preventDefault()
    ;(root as HTMLElement).focus()
    return true
  }
  const first = list[0]
  const last = list[list.length - 1]
  const inside = !!active && root.contains(active)
  if (e.shiftKey && (active === first || !inside || active === root)) {
    e.preventDefault()
    last.focus()
    return true
  }
  if (!e.shiftKey && (active === last || !inside)) {
    e.preventDefault()
    first.focus()
    return true
  }
  return false
}

/** What closed lately, and what had the focus before it: for a dialog opened from a menu item, which is gone */
const closed: { root: HTMLElement; opener: HTMLElement | null }[] = []

/** The element to give the focus back to: `opener`, or when that went with what closed, what opened that */
function restoreTarget(opener: HTMLElement | null): HTMLElement | null {
  for (let hops = 0; opener && !opener.isConnected && hops < 5; hops++) {
    const gone = opener
    opener = closed.find((c) => c.root.contains(gone))?.opener ?? null
  }
  return opener?.isConnected ? opener : null
}

/**
 * Gives the focus back, when the caller goes away, to what had it when the caller came: the button that
 * opened a dialog or a menu. Only when the focus is lost (on the page itself) or still inside `root`, so a
 * click elsewhere in between keeps its place.
 */
export function useRestoreFocus(root: React.RefObject<HTMLElement | null>, doc: Document = document): void {
  // Read while rendering: an autofocus inside takes the focus before any effect runs
  const [opener] = useState(() => doc.activeElement as HTMLElement | null)
  useEffect(() => {
    const el = root.current
    return () => {
      if (el) closed.unshift({ root: el, opener })
      closed.length = Math.min(closed.length, 8)
      const active = doc.activeElement
      const lost = !active || active === doc.body || (!!el && el.contains(active))
      const target = lost && opener !== doc.body ? restoreTarget(opener) : null
      target?.focus({ preventScroll: true })
    }
  }, [opener, root, doc])
}
