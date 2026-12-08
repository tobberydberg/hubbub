// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/store/app', () => ({ useApp: { subscribe: () => () => {} } }))
const { forwardKeys, installKeyboardAccess, isMenuKey, leavePage, listKeys, nextRegion, openContextMenu } =
  await import('./a11y')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

describe('nextRegion', () => {
  it('goes round the parts of the window in their order, both ways', () => {
    document.body.innerHTML =
      '<main id="m"><button id="b">x</button></main><aside class="sidebar" id="s"></aside><header class="global-header" id="h"></header>'
    expect(nextRegion(document, false)?.id).toBe('h')
    document.getElementById('b')!.focus()
    expect(nextRegion(document, false)?.id).toBe('h')
    expect(nextRegion(document, true)?.id).toBe('s')
  })
})

describe('listKeys', () => {
  it('moves between the items with the arrows, Home and End, but not out of a field', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    act(() =>
      root.render(
        h(
          'div',
          { tabIndex: 0, className: 'list', onKeyDown: listKeys('.item') },
          ...['one', 'two', 'three'].map((t) => h('div', { key: t, className: 'item' }, t, h('input')))
        )
      )
    )
    const list = host.querySelector<HTMLElement>('.list')!
    const press = (k: string): void =>
      void act(() =>
        (document.activeElement as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
        )
      )
    const at = (): string | null => document.activeElement?.textContent ?? null
    list.focus()
    press('ArrowUp')
    expect(at()).toBe('three')
    press('ArrowUp')
    expect(at()).toBe('two')
    press('Home')
    expect(at()).toBe('one')
    press('End')
    expect(at()).toBe('three')
    host.querySelector('input')!.focus()
    press('ArrowDown')
    expect(document.activeElement?.tagName).toBe('INPUT')
    act(() => root.unmount())
  })
})

const keydown = (el: Element, key: string, opts: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts })
  act(() => void el.dispatchEvent(e))
  return e
}

describe('pages of the server as F6 stops', () => {
  it('stops at a page after the part it is in, and leaves it for the next or previous part', () => {
    document.body.innerHTML =
      '<header class="global-header"><button id="h">h</button></header><aside class="sidebar" id="s"></aside>' +
      '<main id="m"><button id="close">x</button><div class="embedded-page" tabindex="0" id="p"></div></main>' +
      '<aside class="rhs"><button id="r">r</button></aside>'
    document.getElementById('close')!.focus()
    expect(nextRegion(document, false)?.id).toBe('p')
    expect(nextRegion(document, false, document.getElementById('p'))?.className).toBe('rhs')
    expect(nextRegion(document, true, document.getElementById('p'))?.id).toBe('m')
    const page = document.getElementById('p')!
    leavePage(page, false)
    expect(document.activeElement?.id).toBe('r')
    // Back: the part it's in, on its first control (not the page again)
    leavePage(page, true)
    expect(document.activeElement?.id).toBe('close')
  })

  it('leaves for what comes next where there are no parts (the popped-out call)', () => {
    document.body.innerHTML =
      '<button id="a">a</button><div class="embedded-page" tabindex="0" id="p"></div><button id="b">b</button>'
    const page = document.getElementById('p')!
    leavePage(page, false)
    expect(document.activeElement?.id).toBe('b')
    leavePage(page, true)
    expect(document.activeElement?.id).toBe('a')
  })
})

describe('the Menu key', () => {
  it('is the Menu key, or Shift+F10 alone', () => {
    const k = (key: string, mods: Partial<KeyboardEvent> = {}) =>
      isMenuKey({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods })
    expect(k('ContextMenu')).toBe(true)
    expect(k('F10', { shiftKey: true })).toBe(true)
    expect(k('F10')).toBe(false)
    expect(k('F10', { shiftKey: true, metaKey: true })).toBe(false)
  })

  it("opens what a right-click opens, at the element: its own, the active row's, or its ⋯ button's", () => {
    document.body.innerHTML =
      '<div id="row"></div><div id="list" aria-activedescendant="opt"><div id="opt"></div></div>' +
      '<div id="post"><button data-row-menu id="more">⋯</button></div><div id="none"></div>'
    const seen: string[] = []
    document.addEventListener('contextmenu', (e) => {
      const id = (e.target as Element).id
      seen.push(id)
      if (id !== 'post' && id !== 'none') e.preventDefault()
    })
    document.getElementById('more')!.addEventListener('click', () => seen.push('more clicked'))
    expect(openContextMenu(document.getElementById('row')!)).toBe(true)
    expect(openContextMenu(document.getElementById('list')!)).toBe(true)
    expect(openContextMenu(document.getElementById('post')!)).toBe(true)
    expect(openContextMenu(document.getElementById('none')!)).toBe(false)
    expect(seen).toEqual(['row', 'opt', 'post', 'more clicked', 'none'])
  })

  it("opens the focused row's menu from the keyboard, and not from a field", () => {
    installKeyboardAccess()
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const opened = vi.fn()
    act(() =>
      root.render(
        h(
          'div',
          null,
          h('div', {
            id: 'row',
            tabIndex: 0,
            onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), opened(e.clientX))
          }),
          h('input', { id: 'field', onContextMenu: () => opened('field') })
        )
      )
    )
    const row = document.getElementById('row')!
    row.focus()
    expect(keydown(row, 'F10', { shiftKey: true }).defaultPrevented).toBe(true)
    expect(keydown(row, 'ContextMenu').defaultPrevented).toBe(true)
    expect(opened).toHaveBeenCalledTimes(2)
    // The system's own right-click that follows the key is left out
    const again = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    Object.defineProperty(again, 'isTrusted', { value: true })
    act(() => void row.dispatchEvent(again))
    expect(opened).toHaveBeenCalledTimes(2)
    const field = document.getElementById('field')!
    field.focus()
    expect(keydown(field, 'ContextMenu').defaultPrevented).toBe(false)
    expect(opened).toHaveBeenCalledTimes(2)
    act(() => root.unmount())
  })
})

describe('forwardKeys', () => {
  it("sends a frame's keys on to the window, but not those that move in the frame or copy", () => {
    document.body.innerHTML = '<div id="f"></div>'
    const frame = document.getElementById('f')!
    const inner = document.implementation.createHTMLDocument('message')
    forwardKeys(inner, frame)
    const got: string[] = []
    document.addEventListener('keydown', (e) => {
      got.push(`${e.shiftKey ? 'Shift+' : ''}${e.key}`)
      if (e.key === 'r') e.preventDefault()
    })
    for (const [k, opts] of [
      ['F6', { shiftKey: true }],
      ['r', {}],
      ['Tab', {}],
      ['ArrowDown', {}],
      ['c', { metaKey: true }],
      ['Escape', {}]
    ] as const)
      keydown(inner.body, k, opts)
    expect(got).toEqual(['Shift+F6', 'r', 'Escape'])
    // Handled in the window: not in the frame either
    expect(keydown(inner.body, 'r').defaultPrevented).toBe(true)
  })
})
