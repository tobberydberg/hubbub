import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight } from 'lucide-react'
import { useRestoreFocus } from './focus'
import { MenuAim, type SubHandle } from '@renderer/lib/menu-aim'

export interface Anchor {
  x: number
  y: number
  /** Height of the anchor element, so the menu can flip above it */
  height?: number
  /** Align the popover's right edge with x instead of its left edge */
  alignRight?: boolean
}

export function anchorFrom(el: Element, align: 'left' | 'right' = 'left'): Anchor {
  const r = el.getBoundingClientRect()
  return {
    x: align === 'left' ? r.left : r.right,
    y: r.bottom + 4,
    height: r.height + 8,
    alignRight: align === 'right'
  }
}

interface PopoverProps {
  anchor: Anchor
  onClose: () => void
  children: ReactNode
  className?: string
  /** "menu": a list of actions, walked with the arrow keys (see Menu) */
  role?: 'menu' | 'dialog'
}

/** A menu's items, in order: what the arrow keys walk */
const ITEMS = '.menu-item:not(:disabled), [role^="menuitem"]:not([aria-disabled="true"]):not(:disabled)'
const itemsOf = (root: HTMLElement): HTMLElement[] =>
  [...new Set(root.querySelectorAll<HTMLElement>(ITEMS))].filter(
    (el) =>
      // Its own, not those of a submenu open inside it
      (!root.matches('[role="menu"]') || el.closest('[role="menu"]') === root) &&
      (typeof el.checkVisibility !== 'function' || el.checkVisibility())
  )
/** Where typing goes: not a key for walking the menu */
const isField = (el: Element | null): boolean =>
  !!el && (el.matches('input, textarea, select') || (el as HTMLElement).isContentEditable)
/** Where the focus goes in a menu: its search field (a list to filter), else its first item */
const firstOf = (root: HTMLElement): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('input')].find((f) => f.closest('[role="menu"]') === root) ??
  itemsOf(root)[0]
/** The mouse over a menu: over its own items, or in a submenu open in it */
const track = (e: React.MouseEvent, menu: HTMLElement, aim: MenuAim): void => {
  const target = e.target as Element
  if (target.closest?.('[role="menu"]') !== menu) return aim.keep()
  aim.move({ x: e.clientX, y: e.clientY }, target.closest('.menu-item'))
}
/** Walking a menu's items closes a submenu open beside them */
const WALK = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])
/** A control the focus was on when the popover opened, so it was opened on purpose (not by hovering) */
const OPENERS = 'button, a[href], [role="button"], [role^="menuitem"], [tabindex]:not([tabindex="-1"])'

/**
 * The keys of a menu: ↑ ↓ to the item before or after (round), Home and End, typing the start of an item's
 * name, Enter or Space to choose; Tab closes it. From a field inside (a search), ↓ goes to the items.
 */
export function menuKey(
  e: React.KeyboardEvent,
  root: HTMLElement,
  onClose: () => void,
  typed: { text: string; at: number }
): void {
  const items = itemsOf(root)
  const active = root.ownerDocument.activeElement as HTMLElement | null
  const at = active ? items.indexOf(active) : -1
  const go = (i: number): void => {
    e.preventDefault()
    items[(i + items.length) % items.length]?.focus()
  }
  if (isField(active) && e.key !== 'ArrowDown' && e.key !== 'Tab') return
  if (!items.length && e.key !== 'Tab') return
  switch (e.key) {
    case 'ArrowDown':
      return go(at + 1)
    case 'ArrowUp':
      return go(at < 0 ? -1 : at - 1)
    case 'Home':
      return go(0)
    case 'End':
      return go(-1)
    case 'Tab':
      e.preventDefault()
      return onClose()
    case 'Enter':
    case ' ':
      // Buttons do this themselves
      if (active && at >= 0 && active.tagName !== 'BUTTON') {
        e.preventDefault()
        active.click()
      }
      return
  }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
    const now = Date.now()
    typed.text = (now - typed.at < 700 ? typed.text : '') + e.key.toLowerCase()
    typed.at = now
    const name = (el: HTMLElement): string => (el.textContent ?? '').trim().toLowerCase()
    // Typing one letter (again) goes on to the next item with it; more letters, to the first that starts so
    const from = (i: number): HTMLElement[] => [...items.slice(i), ...items.slice(0, i)]
    const same = [...typed.text].every((c) => c === typed.text[0])
    const hit = same
      ? from(at + 1).find((el) => name(el).startsWith(typed.text[0]))
      : from(Math.max(at, 0)).find((el) => name(el).startsWith(typed.text))
    if (hit) {
      e.preventDefault()
      hit.focus()
    }
  }
}

/** The document popovers open in: the main window's, or the popped-out call window's */
export const PortalDocument = createContext<Document | null>(null)

/** What a menu's submenus need of it: to close the whole menu, and its submenus (which one is open) */
interface MenuTree {
  close: () => void
  aim: MenuAim
}
const MenuTreeContext = createContext<MenuTree | null>(null)

/** Fixed-position layer that stays within the viewport and closes on outside click or Escape. */
export function Popover({ anchor, onClose, children, className = 'popover', role }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const doc = useContext(PortalDocument) ?? document
  const win = doc.defaultView ?? window
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [typed] = useState(() => ({ text: '', at: 0 }))
  // Closed, the focus goes back to what opened it
  useRestoreFocus(ref, doc)
  // Its submenus (MenuSub): which is open, and which opens under the mouse
  const [aim] = useState(() => new MenuAim())
  const closing = useRef(onClose)
  closing.current = onClose
  const tree = useMemo<MenuTree>(() => ({ close: () => closing.current(), aim }), [aim])
  useEffect(() => () => aim.stop(), [aim])

  // Once it's placed (hidden until then, and what's hidden can't take the focus)
  const placed = pos !== null
  useEffect(() => {
    const el = ref.current
    if (!placed || !el || el.contains(doc.activeElement)) return
    // A menu takes the keys at once, on its first item; another popover when it was opened from a control
    // (not one that shows on hovering, while you type elsewhere)
    if (role === 'menu') (firstOf(el) ?? el).focus({ preventScroll: true })
    else if (doc.activeElement?.matches(OPENERS)) el.focus({ preventScroll: true })
    // Once, when it shows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = (): void => {
      const { width, height } = el.getBoundingClientRect()
      let left = anchor.alignRight ? anchor.x - width : anchor.x
      let top = anchor.y
      if (top + height > win.innerHeight - 8) top = Math.max(8, anchor.y - (anchor.height ?? 0) - height)
      left = Math.max(8, Math.min(left, win.innerWidth - width - 8))
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
    }
    place()
    // Content that loads after opening (a profile card) changes the size
    const Observer =
      (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ?? ResizeObserver
    const observer = new Observer(place)
    observer.observe(el)
    return () => observer.disconnect()
  }, [anchor, win])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        // A submenu open closes first (the innermost)
        const sub = aim.deepest
        if (sub) sub.close()
        else onClose()
      }
    }
    const t = setTimeout(() => doc.addEventListener('mousedown', onDown), 0)
    doc.addEventListener('keydown', onKey, true)
    win.addEventListener('blur', onClose)
    return () => {
      clearTimeout(t)
      doc.removeEventListener('mousedown', onDown)
      doc.removeEventListener('keydown', onKey, true)
      win.removeEventListener('blur', onClose)
    }
  }, [onClose, doc, win, aim])

  return createPortal(
    <div
      ref={ref}
      className={className}
      role={role}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (role !== 'menu' || !ref.current?.contains(e.target as Node)) return
        if (WALK.has(e.key)) aim.current?.close()
        menuKey(e, ref.current, onClose, typed)
      }}
      onMouseMove={(e) => role === 'menu' && ref.current && track(e, ref.current, aim)}
      onMouseLeave={() => aim.leave()}
      style={{
        left: pos?.left ?? anchor.x,
        top: pos?.top ?? anchor.y,
        visibility: pos ? 'visible' : 'hidden'
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <MenuTreeContext.Provider value={tree}>{children}</MenuTreeContext.Provider>
    </div>,
    doc.body
  )
}

export function Menu(props: PopoverProps) {
  return <Popover role="menu" {...props} className={`menu ${props.className ?? ''}`} />
}

interface ItemProps {
  icon?: ReactNode
  label: ReactNode
  onClick: () => void
  danger?: boolean
  checked?: boolean
  hint?: string
  disabled?: boolean
  /** It opens a list to choose from in the menu's place (›) */
  more?: boolean
}

export function MenuItem({ icon, label, onClick, danger, checked, hint, disabled, more }: ItemProps) {
  return (
    <button
      className={`menu-item${danger ? ' danger' : ''}`}
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      aria-haspopup={more ? 'menu' : undefined}
      tabIndex={-1}
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
      <span>{label}</span>
      {checked && <Check size={16} className="menu-check" />}
      {hint && <span className="menu-hint">{hint}</span>}
      {more && <ChevronRight size={16} className="menu-sub-chevron" aria-hidden />}
    </button>
  )
}

/**
 * An item that opens a submenu beside it (›): under the mouse after a moment, or by clicking it, Enter or →
 * (which go to its first item, or its search field); ← and Escape go back. Once the mouse settles on another
 * item, that one takes over; crossing items on the way into the submenu doesn't (see MenuAim). Its items
 * close the whole menu as any item does. Submenus can hold submenus.
 */
export function MenuSub({
  icon,
  label,
  className,
  children
}: {
  icon?: ReactNode
  label: string
  /** The submenu's own look (a list to filter: "mail-picker") */
  className?: string
  children: ReactNode
}) {
  const tree = useContext(MenuTreeContext)
  const doc = useContext(PortalDocument) ?? document
  const win = doc.defaultView ?? window
  const opener = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  /** Its first item (or field) takes the focus once it shows: opened from the keyboard or a click */
  const focusIn = useRef(false)
  const [focusAsked, askFocus] = useState(0)
  const [typed] = useState(() => ({ text: '', at: 0 }))
  // Its own submenus
  const [inner] = useState(() => new MenuAim())
  const innerTree = useMemo<MenuTree>(() => ({ close: () => tree?.close(), aim: inner }), [tree, inner])

  // The menu holds one handle on it (the same each time), which reaches the latest state
  const now = useRef({ show: (_focus: boolean): void => undefined, hide: (): void => undefined })
  now.current.show = (focus) => {
    tree?.aim.opened(handle)
    focusIn.current = focus
    setOpen(true)
    if (focus) askFocus((n) => n + 1)
  }
  now.current.hide = () => {
    tree?.aim.closed(handle)
    inner.stop()
    // The focus in it goes back to its item
    if (panel.current?.contains(doc.activeElement)) opener.current?.focus({ preventScroll: true })
    setOpen(false)
    setPos(null)
  }
  const [handle] = useState<SubHandle>(() => ({
    open: (focus) => now.current.show(focus),
    close: () => now.current.hide(),
    box: () => panel.current?.getBoundingClientRect() ?? null,
    inner
  }))
  useEffect(() => {
    const el = opener.current
    if (!tree || !el) return
    return tree.aim.add(el, handle)
  }, [tree, handle])
  useEffect(() => () => inner.stop(), [inner])

  // Beside its item, on the side there's room, within the window. Placed, it only moves up, when what's in
  // it grows past the bottom (folders that load); a list filtered shorter stays where it is.
  useLayoutEffect(() => {
    const el = panel.current
    const at = opener.current?.getBoundingClientRect()
    if (!open || !el || !at) return
    const place = (): void => {
      const { width, height } = el.getBoundingClientRect()
      setPos((p) => {
        let left = p?.left ?? at.right - 4
        if (!p && left + width > win.innerWidth - 8) left = Math.max(8, at.left - width + 4)
        const top = Math.max(8, Math.min(p?.top ?? at.top - 9, win.innerHeight - height - 8))
        return p && p.left === left && p.top === top ? p : { left, top }
      })
    }
    place()
    const Observer =
      (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ?? ResizeObserver
    const observer = new Observer(place)
    observer.observe(el)
    return () => observer.disconnect()
  }, [open, win])
  useEffect(() => {
    if (!pos || !focusIn.current || !panel.current) return
    focusIn.current = false
    firstOf(panel.current)?.focus({ preventScroll: true })
  }, [pos, focusAsked])

  return (
    <>
      <button
        ref={opener}
        className={`menu-item menu-sub-item${open ? ' open' : ''}`}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        tabIndex={-1}
        onClick={() => handle.open(true)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight') return
          e.preventDefault()
          handle.open(true)
        }}
      >
        {icon}
        <span>{label}</span>
        <ChevronRight size={16} className="menu-sub-chevron" aria-hidden />
      </button>
      {open && (
        <div
          ref={panel}
          className={`menu menu-sub-panel${className ? ` ${className}` : ''}`}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          style={{
            left: pos?.left ?? 0,
            top: pos?.top ?? 0,
            visibility: pos ? 'visible' : 'hidden'
          }}
          onMouseEnter={() => {
            // Typing goes to its search field once the mouse is in it (opened under the mouse); the arrows
            // go on from there (↓ to its items, ← back)
            const el = panel.current
            const field = el && firstOf(el)
            if (el && field && isField(field) && !el.contains(doc.activeElement))
              field.focus({ preventScroll: true })
          }}
          onMouseMove={(e) => panel.current && track(e, panel.current, inner)}
          onMouseLeave={() => inner.leave()}
          onKeyDown={(e) => {
            if (!panel.current) return
            // Its own keys only: the menu it's in doesn't walk them too
            e.stopPropagation()
            const active = doc.activeElement
            // (in its search field, ← moves in the text, back out only from its start)
            const inText =
              active instanceof HTMLInputElement && (active.selectionStart !== 0 || active.selectionEnd !== 0)
            if (e.key === 'ArrowLeft' && !inText) {
              e.preventDefault()
              handle.close()
              opener.current?.focus()
              return
            }
            if (WALK.has(e.key)) inner.current?.close()
            menuKey(e, panel.current, tree?.close ?? handle.close, typed)
          }}
        >
          <MenuTreeContext.Provider value={innerTree}>{children}</MenuTreeContext.Provider>
        </div>
      )}
    </>
  )
}

export function MenuSeparator() {
  return <div className="menu-sep" role="separator" />
}

export function MenuTitle({ children }: { children: ReactNode }) {
  return (
    <div className="menu-title" role="presentation">
      {children}
    </div>
  )
}

/** Small helper hook for components that open one menu at a time. */
export function useMenuState<T = true>() {
  const [state, setState] = useState<{ anchor: Anchor; data: T } | null>(null)
  return {
    state,
    open: (anchor: Anchor, data: T) => setState({ anchor, data }),
    close: () => setState(null)
  }
}
