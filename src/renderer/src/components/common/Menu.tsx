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

/** What a menu's submenus need of it: to close the whole menu, and the one submenu open in it */
interface MenuTree {
  close: () => void
  /** Closes the submenu open, if any */
  sub: { current: (() => void) | null }
  /** Keeps the submenu open: the mouse got to it (past another item on the way) */
  keep: () => void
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
  // A submenu open in it (MenuSub), and the moment it closes once the mouse is on another item
  const sub = useRef<(() => void) | null>(null)
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closing = useRef(onClose)
  closing.current = onClose
  const tree = useMemo<MenuTree>(
    () => ({
      close: () => closing.current(),
      sub,
      keep: () => {
        if (leaving.current) clearTimeout(leaving.current)
        leaving.current = null
      }
    }),
    []
  )
  useEffect(() => () => void (leaving.current && clearTimeout(leaving.current)), [])

  // Once it's placed (hidden until then, and what's hidden can't take the focus)
  const placed = pos !== null
  useEffect(() => {
    const el = ref.current
    if (!placed || !el || el.contains(doc.activeElement)) return
    // A menu takes the keys at once, on its first item; another popover when it was opened from a control
    // (not one that shows on hovering, while you type elsewhere)
    if (role === 'menu') (itemsOf(el)[0] ?? el).focus({ preventScroll: true })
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
        // A submenu open closes first
        if (sub.current) sub.current()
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
  }, [onClose, doc, win])

  return createPortal(
    <div
      ref={ref}
      className={className}
      role={role}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (role === 'menu' && ref.current?.contains(e.target as Node))
          menuKey(e, ref.current, onClose, typed)
      }}
      onMouseOver={(e) => {
        // Another of its items under the mouse: the submenu open closes, a moment later (the mouse may
        // only be passing on its way to it)
        const item = (e.target as Element).closest?.('.menu-item')
        if (!sub.current || !item || item.closest('[role="menu"]') !== ref.current) return
        if (item.getAttribute('aria-expanded') === 'true' || leaving.current) return
        leaving.current = setTimeout(() => {
          leaving.current = null
          sub.current?.()
        }, 250)
      }}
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
 * (which go to its first item); ← and Escape go back. Its items close the whole menu as any item does.
 */
export function MenuSub({
  icon,
  label,
  children
}: {
  icon?: ReactNode
  label: ReactNode
  children: ReactNode
}) {
  const tree = useContext(MenuTreeContext)
  const doc = useContext(PortalDocument) ?? document
  const win = doc.defaultView ?? window
  const opener = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  /** Its first item takes the focus once it shows (opened from the keyboard or a click) */
  const [focusFirst, setFocusFirst] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [typed] = useState(() => ({ text: '', at: 0 }))

  // The menu holds one way to close it (the same each time), which reaches the latest state
  const closeNow = useRef<() => void>(() => undefined)
  closeNow.current = () => {
    // The focus in it goes back to its item
    if (panel.current?.contains(doc.activeElement)) opener.current?.focus({ preventScroll: true })
    setOpen(false)
    setPos(null)
  }
  const [close] = useState<() => void>(() => () => {
    if (tree?.sub.current === close) tree.sub.current = null
    closeNow.current()
  })
  const show = (focus: boolean): void => {
    if (hover.current) clearTimeout(hover.current)
    tree?.keep()
    // Another submenu open in the menu closes
    if (tree?.sub.current && tree.sub.current !== close) tree.sub.current()
    if (tree) tree.sub.current = close
    setFocusFirst(focus)
    setOpen(true)
  }
  useEffect(
    () => () => {
      if (hover.current) clearTimeout(hover.current)
      if (tree?.sub.current === close) tree.sub.current = null
    },
    [tree, close]
  )

  // Beside its item, on the side there's room, within the window
  useLayoutEffect(() => {
    const el = panel.current
    const at = opener.current?.getBoundingClientRect()
    if (!open || !el || !at) return
    const { width, height } = el.getBoundingClientRect()
    let left = at.right - 4
    if (left + width > win.innerWidth - 8) left = Math.max(8, at.left - width + 4)
    const top = Math.max(8, Math.min(at.top - 9, win.innerHeight - height - 8))
    setPos({ left, top })
  }, [open, win])
  useEffect(() => {
    if (pos && focusFirst && panel.current) itemsOf(panel.current)[0]?.focus({ preventScroll: true })
  }, [pos, focusFirst])

  return (
    <>
      <button
        ref={opener}
        className={`menu-item menu-sub-item${open ? ' open' : ''}`}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        tabIndex={-1}
        onClick={() => show(true)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight') return
          e.preventDefault()
          show(true)
        }}
        onMouseEnter={() => {
          if (open) return tree?.keep()
          if (hover.current) clearTimeout(hover.current)
          hover.current = setTimeout(() => show(false), 120)
        }}
        onMouseLeave={() => {
          if (hover.current) clearTimeout(hover.current)
        }}
      >
        {icon}
        <span>{label}</span>
        <ChevronRight size={16} className="menu-sub-chevron" aria-hidden />
      </button>
      {open && (
        <div
          ref={panel}
          className="menu menu-sub-panel"
          role="menu"
          tabIndex={-1}
          style={{
            left: pos?.left ?? 0,
            top: pos?.top ?? 0,
            visibility: pos ? 'visible' : 'hidden'
          }}
          onMouseEnter={() => tree?.keep()}
          onKeyDown={(e) => {
            if (!panel.current) return
            // Its own keys only: the menu it's in doesn't walk them too
            e.stopPropagation()
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              close()
              opener.current?.focus()
              return
            }
            menuKey(e, panel.current, tree?.close ?? close, typed)
          }}
        >
          {children}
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
