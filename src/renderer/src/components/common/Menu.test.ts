// @vitest-environment happy-dom
import { act, createElement as h, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Menu, MenuItem, MenuSeparator, MenuSub } from './Menu'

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
})
