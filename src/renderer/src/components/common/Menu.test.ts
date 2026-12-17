// @vitest-environment happy-dom
import { act, createElement as h, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Menu, MenuItem, MenuSeparator, MenuSub } from './Menu'
import { AIM_MS, HOVER_MS } from '@renderer/lib/menu-aim'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const key = (k: string, opts: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts })
  act(() => void (document.activeElement ?? document.body).dispatchEvent(e))
  return e
}
const focused = (): string => (document.activeElement?.textContent ?? '').trim()

function Page({ onPick }: { onPick: (what: string) => void }) {
  const [open, setOpen] = useState(false)
  const item = (label: string, extra: object = {}) =>
    h(MenuItem, { key: label, label, onClick: () => (onPick(label), setOpen(false)), ...extra })
  return h(
    'div',
    null,
    h('button', { 'data-t': 'opener', onClick: () => setOpen(true) }, 'Actions'),
    open &&
      h(Menu, {
        anchor: { x: 0, y: 0 },
        onClose: () => setOpen(false),
        children: [
          item('Reply'),
          item('Rename'),
          item('Archive', { disabled: true }),
          h(MenuSeparator, { key: 'sep' }),
          item('Pin', { checked: true }),
          item('Delete', { danger: true })
        ]
      })
  )
}

const openMenu = (onPick = vi.fn()): ReturnType<typeof vi.fn> => {
  act(() => root.render(h(Page, { onPick })))
  const opener = host.querySelector<HTMLButtonElement>('[data-t=opener]')!
  opener.focus()
  act(() => opener.click())
  return onPick
}

describe('Menu', () => {
  it('is a menu of menu items, starting on the first', () => {
    openMenu()
    const menu = document.querySelector('[role=menu]')!
    expect([...menu.querySelectorAll('[role^=menuitem]')].map((e) => e.getAttribute('role'))).toEqual([
      'menuitem',
      'menuitem',
      'menuitem',
      'menuitemcheckbox',
      'menuitem'
    ])
    expect(menu.querySelector('[role=menuitemcheckbox]')?.getAttribute('aria-checked')).toBe('true')
    expect(menu.querySelector('[role=separator]')).not.toBeNull()
    expect(focused()).toBe('Reply')
  })

  it('walks with the arrows (round, past what is disabled), Home and End', () => {
    openMenu()
    key('ArrowDown')
    expect(focused()).toBe('Rename')
    key('ArrowDown')
    expect(focused()).toBe('Pin')
    key('ArrowDown')
    key('ArrowDown')
    expect(focused()).toBe('Reply')
    key('ArrowUp')
    expect(focused()).toBe('Delete')
    key('Home')
    expect(focused()).toBe('Reply')
    key('End')
    expect(focused()).toBe('Delete')
  })

  it('goes to an item by typing the start of its name', () => {
    openMenu()
    key('p')
    expect(focused()).toBe('Pin')
    key('r')
    // "pr" starts nothing; a new letter later starts again
    expect(focused()).toBe('Pin')
    vi.useFakeTimers({ now: Date.now() + 2000, toFake: ['Date'] })
    key('r')
    expect(focused()).toBe('Reply')
    key('r')
    expect(focused()).toBe('Rename')
    vi.useRealTimers()
  })

  it('chooses with Enter or Space (as buttons do), and Escape gives the focus back to the opener', () => {
    const onPick = openMenu()
    key('ArrowDown')
    // A button chooses itself on Enter; the menu leaves it to the button
    expect(key('Enter').defaultPrevented).toBe(false)
    act(() => (document.activeElement as HTMLElement).click())
    expect(onPick).toHaveBeenCalledWith('Rename')
    expect(document.querySelector('[role=menu]')).toBeNull()
    expect(document.activeElement?.getAttribute('data-t')).toBe('opener')

    act(() => document.querySelector<HTMLButtonElement>('[data-t=opener]')!.click())
    expect(document.querySelector('[role=menu]')).not.toBeNull()
    key('Escape')
    expect(document.querySelector('[role=menu]')).toBeNull()
    expect(document.activeElement?.getAttribute('data-t')).toBe('opener')
  })

  it('closes on Tab', () => {
    openMenu()
    expect(key('Tab').defaultPrevented).toBe(true)
    expect(document.querySelector('[role=menu]')).toBeNull()
    expect(document.activeElement?.getAttribute('data-t')).toBe('opener')
  })

  it('opens a submenu beside its item, which walks its own items; ← and Escape go back to it', () => {
    const onPick = vi.fn()
    function WithSub() {
      const [open, setOpen] = useState(true)
      const item = (label: string) =>
        h(MenuItem, { key: label, label, onClick: () => (onPick(label), setOpen(false)) })
      return open
        ? h(Menu, {
            anchor: { x: 0, y: 0 },
            onClose: () => setOpen(false),
            children: [
              item('Reply'),
              h(MenuSub, { key: 'sub', label: 'Share', children: [item('Task'), item('Event')] }),
              item('Delete')
            ]
          })
        : null
    }
    act(() => root.render(h(WithSub)))
    expect(focused()).toBe('Reply')
    key('ArrowDown')
    expect(focused()).toBe('Share')
    expect(document.querySelectorAll('[role=menu]')).toHaveLength(1)
    // → opens it at its first item; the arrows stay in it
    key('ArrowRight')
    const menus = document.querySelectorAll('[role=menu]')
    expect(menus).toHaveLength(2)
    expect(menus[1].parentElement?.closest('[role=menu]')).toBe(menus[0])
    expect(focused()).toBe('Task')
    key('ArrowDown')
    expect(focused()).toBe('Event')
    key('ArrowDown')
    expect(focused()).toBe('Task')
    key('ArrowLeft')
    expect(document.querySelectorAll('[role=menu]')).toHaveLength(1)
    expect(focused()).toBe('Share')
    // The menu's own arrows don't go into it
    key('ArrowDown')
    expect(focused()).toBe('Delete')
    key('ArrowUp')
    // Clicked open, Escape closes only it
    act(() => (document.activeElement as HTMLElement).click())
    expect(focused()).toBe('Task')
    expect(document.activeElement?.closest('[role=menu]')?.parentElement).not.toBeNull()
    key('Escape')
    expect(document.querySelectorAll('[role=menu]')).toHaveLength(1)
    expect(focused()).toBe('Share')
    expect(document.querySelector('[aria-haspopup=menu]')?.getAttribute('aria-expanded')).toBe('false')
    // Its items close the whole menu
    act(() => (document.activeElement as HTMLElement).click())
    act(() => (document.activeElement as HTMLElement).click())
    expect(onPick).toHaveBeenCalledWith('Task')
    expect(document.querySelector('[role=menu]')).toBeNull()
  })

  /** A menu with submenus: Share (Task, Event), a plain Archive, Move to (a field to filter, folders, and
   * More › with Copy to inside) */
  const onPick = vi.fn()
  function Subs() {
    const [open, setOpen] = useState(true)
    const item = (label: string) =>
      h(MenuItem, { key: label, label, onClick: () => (onPick(label), setOpen(false)) })
    return open
      ? h(Menu, {
          anchor: { x: 0, y: 0 },
          onClose: () => setOpen(false),
          children: [
            item('Reply'),
            h(MenuSub, { key: 'share', label: 'Share', children: [item('Task'), item('Event')] }),
            item('Archive'),
            h(MenuSub, {
              key: 'move',
              label: 'Move to',
              className: 'mail-picker',
              children: [h('input', { key: 'f', 'data-t': 'filter' }), item('Inbox'), item('Projects')]
            }),
            h(MenuSub, {
              key: 'more',
              label: 'More',
              children: [
                item('Print'),
                h(MenuSub, { key: 'copy', label: 'Copy to', children: [item('Old')] })
              ]
            })
          ]
        })
      : null
  }
  const byText = (text: string): HTMLElement =>
    [...document.querySelectorAll<HTMLElement>('.menu-item')].find((e) => e.textContent?.trim() === text)!
  const moveOver = (text: string, x: number, y: number): void =>
    act(
      () =>
        void byText(text).dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y })
        )
    )
  const panels = (): string[] =>
    [...document.querySelectorAll('.menu-sub-panel')].map((p) => p.getAttribute('aria-label') ?? '')

  it('opens a submenu under the mouse, and the one under it once the mouse settles on another item', () => {
    vi.useFakeTimers()
    act(() => root.render(h(Subs)))
    moveOver('Share', 50, 50)
    expect(panels()).toEqual([])
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    expect(panels()).toEqual(['Share'])
    expect(byText('Share').getAttribute('aria-expanded')).toBe('true')
    // Opened under the mouse, the focus stays where it was
    expect(focused()).toBe('Reply')
    // Down to Move to (not toward the submenu, which happy-dom puts at 0,0): it takes over
    moveOver('Archive', 50, 90)
    moveOver('Move to', 50, 120)
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    expect(panels()).toEqual(['Move to'])
    expect(byText('Share').getAttribute('aria-expanded')).toBe('false')
    // To a plain item: it closes
    moveOver('Archive', 50, 90)
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    expect(panels()).toEqual([])
    vi.useRealTimers()
  })

  it('keeps the submenu while the mouse heads into it across other items', () => {
    vi.useFakeTimers()
    act(() => root.render(h(Subs)))
    moveOver('Share', 50, 10)
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    // happy-dom's submenu is at 0,0: heading for it is to the left and up
    moveOver('Archive', 40, 9)
    act(() => void vi.advanceTimersByTime(AIM_MS - 20))
    moveOver('Archive', 30, 8)
    act(() => void vi.advanceTimersByTime(AIM_MS - 20))
    expect(panels()).toEqual(['Share'])
    // Resting there, Archive takes over
    act(() => void vi.advanceTimersByTime(20))
    expect(panels()).toEqual([])
    vi.useRealTimers()
  })

  it('gives a submenu with a field the keys: opened by key or click the field has the focus', () => {
    act(() => root.render(h(Subs)))
    key('End')
    key('ArrowUp')
    expect(focused()).toBe('Move to')
    key('ArrowRight')
    const filter = document.querySelector<HTMLInputElement>('[data-t=filter]')!
    expect(document.activeElement).toBe(filter)
    expect(filter.closest('.menu-sub-panel')?.classList.contains('mail-picker')).toBe(true)
    // ← in the text moves in it; from its start, back to the item
    filter.value = 'pro'
    filter.setSelectionRange(3, 3)
    key('ArrowLeft')
    expect(panels()).toEqual(['Move to'])
    filter.setSelectionRange(0, 0)
    key('ArrowLeft')
    expect(panels()).toEqual([])
    expect(focused()).toBe('Move to')
    // Clicked: the field again; ↓ to the folders
    act(() => byText('Move to').click())
    expect(document.activeElement?.getAttribute('data-t')).toBe('filter')
    key('ArrowDown')
    expect(focused()).toBe('Inbox')
    key('ArrowDown')
    expect(focused()).toBe('Projects')
  })

  it('puts the focus in a field when the mouse goes into a submenu opened under it', () => {
    vi.useFakeTimers()
    act(() => root.render(h(Subs)))
    moveOver('Move to', 50, 120)
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    expect(focused()).toBe('Reply')
    const panel = document.querySelector('.menu-sub-panel')!
    // (React makes mouseenter of the mouseout of what the mouse left)
    act(
      () =>
        void byText('Move to').dispatchEvent(
          new MouseEvent('mouseout', { bubbles: true, relatedTarget: panel })
        )
    )
    expect(document.activeElement?.getAttribute('data-t')).toBe('filter')
    vi.useRealTimers()
  })

  it('closes a submenu open under the mouse when the arrows walk the menu', () => {
    vi.useFakeTimers()
    act(() => root.render(h(Subs)))
    moveOver('Share', 50, 50)
    act(() => void vi.advanceTimersByTime(HOVER_MS))
    expect(panels()).toEqual(['Share'])
    key('ArrowDown')
    expect(panels()).toEqual([])
    expect(focused()).toBe('Share')
    vi.useRealTimers()
  })

  it('has submenus in submenus; Escape closes the innermost first, then the menu', () => {
    act(() => root.render(h(Subs)))
    key('End')
    key('ArrowRight')
    expect(focused()).toBe('Print')
    key('ArrowDown')
    key('ArrowRight')
    expect(focused()).toBe('Old')
    expect(panels()).toEqual(['More', 'Copy to'])
    key('Escape')
    expect(panels()).toEqual(['More'])
    expect(focused()).toBe('Copy to')
    key('Escape')
    expect(panels()).toEqual([])
    expect(focused()).toBe('More')
    key('Escape')
    expect(document.querySelector('[role=menu]')).toBeNull()
  })
})
