// @vitest-environment happy-dom
import { act, createElement as h, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rowByName, syncTabStops, useRovingList, type RovingOptions } from './roving'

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
const focused = (): string => document.activeElement?.getAttribute('data-name') ?? ''
const stops = (): string[] =>
  [...document.querySelectorAll('.row[tabindex="0"]')].map((el) => el.getAttribute('data-name') ?? '')
const frame = (): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, 40)))

const NAMES = ['Alice', 'Anna', 'Bob', 'Carol', 'Dave']

/** A list of rows (divs, not controls), one of them current, with a field and a ⋯ button in each */
function List({ opts, onClick }: { opts: Omit<RovingOptions, 'item'>; onClick?: (name: string) => void }) {
  const [current, setCurrent] = useState('Bob')
  const roving = useRovingList({ item: '.row', ...opts })
  return h(
    'div',
    null,
    h('button', { 'data-name': 'before', onClick: () => setCurrent('Dave') }, 'Before'),
    h(
      'div',
      { ...roving, 'data-name': 'list' },
      NAMES.map((n) =>
        h(
          'div',
          {
            key: n,
            className: `row${n === current ? ' active' : ''}`,
            'data-name': n,
            onClick: () => onClick?.(n)
          },
          h('span', { className: 'name' }, n),
          h('button', { 'data-name': `${n}-more`, tabIndex: -1 }, '⋯')
        )
      )
    ),
    h('input', { 'data-name': 'after' })
  )
}

describe('syncTabStops', () => {
  it('makes one row the Tab stop: the focused, the one last left, the current, else the first', () => {
    document.body.innerHTML = '<ul><li>a</li><li class="on">b</li><li>c</li></ul>'
    const list = document.querySelector('ul')!
    const [a, b, c] = [...list.querySelectorAll('li')]
    const tabs = (): string[] => [a, b, c].map((x) => x.getAttribute('tabindex')!)
    expect(syncTabStops(list, { item: 'li', current: '.on' })).toBe(b)
    expect(tabs()).toEqual(['-1', '0', '-1'])
    expect(syncTabStops(list, { item: 'li', current: '.on' }, c)).toBe(c)
    c.focus()
    a.focus()
    expect(syncTabStops(list, { item: 'li', current: '.on' }, c)).toBe(a)
    expect(tabs()).toEqual(['0', '-1', '-1'])
    expect(syncTabStops(list, { item: 'li' })).toBe(a)
  })
})

describe('rowByName', () => {
  const rows = NAMES.map((n) => Object.assign(document.createElement('div'), { textContent: n }))
  const name = (el: HTMLElement): string => el.textContent!.toLowerCase()
  it('goes on to the next row with a letter typed again, and to the first that starts with more', () => {
    expect(rowByName(rows, -1, 'a', name)?.textContent).toBe('Alice')
    expect(rowByName(rows, 0, 'a', name)?.textContent).toBe('Anna')
    expect(rowByName(rows, 1, 'aa', name)?.textContent).toBe('Alice')
    expect(rowByName(rows, 0, 'an', name)?.textContent).toBe('Anna')
    expect(rowByName(rows, 4, 'c', name)?.textContent).toBe('Carol')
    expect(rowByName(rows, 0, 'x', name)).toBeUndefined()
  })
})

describe('useRovingList', () => {
  it('is one Tab stop, on the current row, and walks the rows with the arrows, Home and End', async () => {
    act(() => root.render(h(List, { opts: { current: '.active' } })))
    await frame()
    expect(stops()).toEqual(['Bob'])
    ;(document.querySelector('[data-name="Bob"]') as HTMLElement).focus()
    expect(key('ArrowDown').defaultPrevented).toBe(true)
    expect(focused()).toBe('Carol')
    expect(stops()).toEqual(['Carol'])
    key('End')
    expect(focused()).toBe('Dave')
    key('ArrowDown')
    expect(focused()).toBe('Dave')
    key('Home')
    expect(focused()).toBe('Alice')
    key('ArrowUp')
    expect(focused()).toBe('Alice')
    // From a control inside a row, ↑ ↓ go on to the rows
    ;(document.querySelector('[data-name="Bob-more"]') as HTMLElement).focus()
    key('ArrowDown')
    expect(focused()).toBe('Carol')
  })

  it('goes to a row by typing its name, and Enter or Space does what a click does', async () => {
    const onClick = vi.fn()
    act(() => root.render(h(List, { opts: { name: '.name' }, onClick })))
    await frame()
    ;(document.querySelector('[data-name="Alice"]') as HTMLElement).focus()
    key('a')
    expect(focused()).toBe('Anna')
    key('c')
    expect(focused()).toBe('Anna')
    await act(() => new Promise<void>((r) => setTimeout(r, 750)))
    key('c')
    expect(focused()).toBe('Carol')
    key('Enter')
    key(' ')
    expect(onClick.mock.calls).toEqual([['Carol'], ['Carol']])
    // Not with a modifier: those are shortcuts of their own
    key('a', { metaKey: true })
    expect(focused()).toBe('Carol')
  })

  it('leaves keys typed in a field alone', async () => {
    act(() => root.render(h(List, { opts: { name: '.name' } })))
    await frame()
    ;(document.querySelector('[data-name="after"]') as HTMLElement).focus()
    expect(key('ArrowDown').defaultPrevented).toBe(false)
    expect(focused()).toBe('after')
  })

  it('leaves the plain arrows to others with noArrows, and follows the current row', async () => {
    act(() => root.render(h(List, { opts: { current: '.active', noArrows: true, follow: true } })))
    await frame()
    ;(document.querySelector('[data-name="Bob"]') as HTMLElement).focus()
    expect(key('ArrowDown').defaultPrevented).toBe(false)
    expect(focused()).toBe('Bob')
    // ⌘/Ctrl with them only moves the focus
    key('ArrowDown', { metaKey: true })
    expect(focused()).toBe('Carol')
    // The current row changes (Notes' J opens the next note): the focus goes along
    act(() => (document.querySelector('[data-name="before"]') as HTMLElement).click())
    ;(document.querySelector('[data-name="Carol"]') as HTMLElement).focus()
    await frame()
    expect(focused()).toBe('Dave')
    expect(stops()).toEqual(['Dave'])
  })

  it('lets a list handle a key first', async () => {
    const onKey = vi.fn((e: React.KeyboardEvent, row: HTMLElement) => {
      if (e.key !== 'F2') return false
      row.setAttribute('data-renamed', '')
      return true
    })
    act(() => root.render(h(List, { opts: { onKey } })))
    await frame()
    ;(document.querySelector('[data-name="Dave"]') as HTMLElement).focus()
    key('F2')
    expect(document.querySelector('[data-name="Dave"]')!.hasAttribute('data-renamed')).toBe(true)
    key('ArrowUp')
    expect(focused()).toBe('Carol')
    expect(onKey).toHaveBeenCalledTimes(2)
  })

  it('moves across and down a grid of tiles', async () => {
    act(() => root.render(h(List, { opts: { grid: true } })))
    await frame()
    // Two tiles to a row
    document
      .querySelectorAll<HTMLElement>('.row')
      .forEach((el, i) => Object.defineProperty(el, 'offsetTop', { value: Math.floor(i / 2) * 100 }))
    ;(document.querySelector('[data-name="Alice"]') as HTMLElement).focus()
    key('ArrowRight')
    expect(focused()).toBe('Anna')
    key('ArrowDown')
    expect(focused()).toBe('Carol')
    key('ArrowLeft')
    expect(focused()).toBe('Bob')
  })
})
