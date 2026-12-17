// Which submenu of a menu is open under the mouse, as on a Mac or in Outlook: a submenu opens a moment after
// the mouse comes to its item, and once the mouse settles on another item that one's submenu opens instead
// (or, for a plain item, the open one closes). On the way from an item to its open submenu the mouse may
// cross other items: while it heads into the submenu (inside the triangle from where it was to the
// submenu's near side) they wait until it stops there.

export interface Point {
  x: number
  y: number
}
export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** Before a submenu opens under the mouse, and before another item takes over from an open one */
export const HOVER_MS = 120
/** How long the mouse rests on its way to the open submenu before the item under it takes over */
export const AIM_MS = 300
/** Leeway above and below the submenu (px) */
const SLACK = 12

const cross = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Has the mouse, from `from` to `p`, gone toward `panel`: is `p` in the triangle from `from` to its near side? */
export function heading(from: Point, p: Point, panel: Box): boolean {
  if (from.x === p.x && from.y === p.y) return false
  // The side facing where the mouse was: a submenu to the right, or one that flipped to the left
  const x = from.x <= panel.left ? panel.left : from.x >= panel.right ? panel.right : null
  if (x === null) return false
  const top = { x, y: panel.top - SLACK }
  const bottom = { x, y: panel.bottom + SLACK }
  const d = [cross(p, from, top), cross(p, top, bottom), cross(p, bottom, from)]
  return !(d.some((v) => v < 0) && d.some((v) => v > 0))
}

/** A submenu, as the menu it's in sees it */
export interface SubHandle {
  /** Opens it: with the focus in it (clicked, from the keyboard), or not (under the mouse) */
  open: (focus: boolean) => void
  close: () => void
  /** Where it is, open */
  box: () => Box | null
  /** The submenus in it */
  inner?: MenuAim
}

/** One menu (or submenu) level: its submenus, the one open, and what the mouse is doing over its items */
export class MenuAim {
  private subs = new Map<Element, SubHandle>()
  private openSub: SubHandle | null = null
  /** The item the mouse is on, which may take over */
  private target: Element | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private aiming = false
  /** The last few places the mouse was, the oldest first */
  private trail: Point[] = []

  /** The submenu open, if any */
  get current(): SubHandle | null {
    return this.openSub
  }

  /** The deepest submenu open in it (what Escape closes) */
  get deepest(): SubHandle | null {
    let sub = this.openSub
    while (sub?.inner?.current) sub = sub.inner.current
    return sub
  }

  /** A submenu's item; gives back a way to forget it */
  add(item: Element, sub: SubHandle): () => void {
    this.subs.set(item, sub)
    return () => {
      if (this.subs.get(item) === sub) this.subs.delete(item)
      if (this.openSub === sub) this.openSub = null
    }
  }

  /** A submenu opened (by the mouse, a click or a key): the one open before closes */
  opened(sub: SubHandle): void {
    this.stop()
    const before = this.openSub
    this.openSub = sub
    if (before && before !== sub) before.close()
  }

  closed(sub: SubHandle): void {
    if (this.openSub === sub) this.openSub = null
  }

  /** The mouse moved over this menu's own items (`item`: the one under it, or none: a line, a title) */
  move(p: Point, item: Element | null): void {
    const from = this.trail[0]
    this.trail = [...this.trail, p].slice(-3)
    const open = this.openSub
    if (!open) {
      if (item === this.target) return
      this.target = item
      this.stop()
      const sub = item && this.subs.get(item)
      if (sub) this.later(HOVER_MS, false, () => sub.open(false))
      return
    }
    if (!item || this.subs.get(item) === open) {
      this.target = item
      this.stop()
      return
    }
    const box = open.box()
    if (from && box && heading(from, p, box)) {
      // On its way: once it stops here, this item takes over
      this.target = item
      this.later(AIM_MS, true, () => this.switchTo(item))
      return
    }
    if (item === this.target && this.timer && !this.aiming) return
    this.target = item
    this.later(HOVER_MS, false, () => this.switchTo(item))
  }

  /** The mouse is in the open submenu (or one in it): it stays open */
  keep(): void {
    this.stop()
    this.target = null
    this.trail = []
  }

  /** The mouse left the menu: nothing more happens until it's back (an open submenu stays open) */
  leave(): void {
    this.keep()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.aiming = false
  }

  private later(ms: number, aiming: boolean, fn: () => void): void {
    this.stop()
    this.aiming = aiming
    this.timer = setTimeout(() => {
      this.timer = null
      this.aiming = false
      fn()
    }, ms)
  }

  private switchTo(item: Element): void {
    const sub = this.subs.get(item)
    // Opening it closes the one open
    if (sub) sub.open(false)
    else this.openSub?.close()
  }
}
