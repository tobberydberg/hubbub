// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/store/app', () => ({ useApp: { subscribe: () => () => {} } }))
const { listKeys, nextRegion } = await import('./a11y')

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
