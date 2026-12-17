import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AIM_MS, HOVER_MS, MenuAim, heading, type Box, type SubHandle } from './menu-aim'

// A menu 200 wide with items 36 high; a submenu open beside it, to the right
const panel: Box = { left: 196, right: 476, top: 40, bottom: 400 }

describe('heading', () => {
  it('is true inside the triangle from where the mouse was to the submenu’s near side', () => {
    // From the middle of an item, down and to the right toward the submenu
    expect(heading({ x: 100, y: 50 }, { x: 130, y: 80 }, panel)).toBe(true)
    // Straight right, and up into the top of it
    expect(heading({ x: 100, y: 50 }, { x: 150, y: 50 }, panel)).toBe(true)
    expect(heading({ x: 100, y: 50 }, { x: 150, y: 40 }, panel)).toBe(true)
  })

  it('is false going down the menu, away from it, or standing still', () => {
    expect(heading({ x: 100, y: 50 }, { x: 100, y: 90 }, panel)).toBe(false)
    expect(heading({ x: 100, y: 50 }, { x: 80, y: 60 }, panel)).toBe(false)
    expect(heading({ x: 100, y: 50 }, { x: 100, y: 50 }, panel)).toBe(false)
    // Steeply down: past its bottom
    expect(heading({ x: 100, y: 50 }, { x: 110, y: 200 }, panel)).toBe(false)
  })

  it('works for a submenu that flipped to the left', () => {
    const left: Box = { left: 0, right: 280, top: 40, bottom: 400 }
    expect(heading({ x: 400, y: 50 }, { x: 370, y: 80 }, left)).toBe(true)
    expect(heading({ x: 400, y: 50 }, { x: 430, y: 80 }, left)).toBe(false)
  })
})

describe('MenuAim', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  /** Two submenus (Labels, Move to) and a plain item (Archive) between them */
  const setup = () => {
    const aim = new MenuAim()
    const opened: string[] = []
    const make = (name: string, box: Box): SubHandle => {
      const sub: SubHandle = {
        open: () => (aim.opened(sub), opened.push(name)),
        close: () => (aim.closed(sub), opened.push(`-${name}`)),
        box: () => (aim.current === sub ? box : null)
      }
      return sub
    }
    const items = { labels: {} as Element, archive: {} as Element, move: {} as Element }
    const labels = make('labels', panel)
    const move = make('move', { ...panel, top: 112, bottom: 472 })
    aim.add(items.labels, labels)
    aim.add(items.move, move)
    return { aim, opened, items, labels, move }
  }

  it('opens a submenu a moment after the mouse comes to its item, not when it only passes', () => {
    const { aim, opened, items } = setup()
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS - 10)
    aim.move({ x: 100, y: 86 }, items.archive)
    vi.advanceTimersByTime(HOVER_MS)
    expect(opened).toEqual([])
    aim.move({ x: 100, y: 122 }, items.move)
    // Moving about on it doesn't start again
    vi.advanceTimersByTime(HOVER_MS - 10)
    aim.move({ x: 104, y: 124 }, items.move)
    vi.advanceTimersByTime(10)
    expect(opened).toEqual(['move'])
  })

  it('switches to the item the mouse settles on: another submenu, or none for a plain item', () => {
    const { aim, opened, items } = setup()
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS)
    // Down the menu (not toward the submenu)
    aim.move({ x: 100, y: 86 }, items.archive)
    vi.advanceTimersByTime(HOVER_MS)
    expect(opened).toEqual(['labels', '-labels'])
    expect(aim.current).toBeNull()
    aim.move({ x: 100, y: 122 }, items.move)
    vi.advanceTimersByTime(HOVER_MS)
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS)
    expect(opened).toEqual(['labels', '-labels', 'move', '-move', 'labels'])
  })

  it('keeps the submenu open while the mouse crosses other items on its way into it', () => {
    const { aim, opened, items, labels } = setup()
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS)
    // Diagonally, over Archive and Move to, toward the submenu
    aim.move({ x: 120, y: 70 }, items.labels)
    aim.move({ x: 140, y: 90 }, items.archive)
    vi.advanceTimersByTime(HOVER_MS)
    aim.move({ x: 160, y: 120 }, items.move)
    vi.advanceTimersByTime(AIM_MS - 50)
    aim.move({ x: 180, y: 140 }, items.move)
    vi.advanceTimersByTime(AIM_MS - 50)
    expect(aim.current).toBe(labels)
    // It got there
    aim.keep()
    vi.advanceTimersByTime(AIM_MS * 2)
    expect(opened).toEqual(['labels'])
  })

  it('lets the item it stops on take over once it rests there', () => {
    const { aim, opened, items, move } = setup()
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS)
    aim.move({ x: 120, y: 70 }, items.labels)
    aim.move({ x: 140, y: 90 }, items.archive)
    aim.move({ x: 160, y: 120 }, items.move)
    vi.advanceTimersByTime(AIM_MS - 1)
    expect(opened).toEqual(['labels'])
    vi.advanceTimersByTime(1)
    expect(opened).toEqual(['labels', '-labels', 'move'])
    expect(aim.current).toBe(move)
  })

  it('cancels what was about to happen when the mouse leaves, or comes back to the open item', () => {
    const { aim, opened, items } = setup()
    aim.move({ x: 100, y: 50 }, items.labels)
    aim.leave()
    vi.advanceTimersByTime(HOVER_MS * 2)
    expect(opened).toEqual([])
    aim.move({ x: 100, y: 50 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS)
    aim.move({ x: 100, y: 90 }, items.archive)
    aim.move({ x: 100, y: 60 }, items.labels)
    vi.advanceTimersByTime(HOVER_MS * 2)
    expect(opened).toEqual(['labels'])
    // Over a line between items nothing changes either
    aim.move({ x: 100, y: 75 }, null)
    vi.advanceTimersByTime(HOVER_MS * 2)
    expect(opened).toEqual(['labels'])
  })

  it('opens one at a time, by a click as well, and finds the innermost open (for Escape)', () => {
    const { aim, opened, labels, move } = setup()
    move.open(true)
    labels.open(true)
    expect(opened).toEqual(['move', '-move', 'labels'])
    const inner = new MenuAim()
    const nested: SubHandle = {
      open: () => inner.opened(nested),
      close: () => inner.closed(nested),
      box: () => null
    }
    labels.inner = inner
    expect(aim.deepest).toBe(labels)
    nested.open(true)
    expect(aim.deepest).toBe(nested)
    // Forgotten (gone from the page), it's no longer open
    const forget = aim.add({} as Element, move)
    move.open(true)
    forget()
    expect(aim.current).toBeNull()
  })
})
