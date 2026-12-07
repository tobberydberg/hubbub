// @vitest-environment happy-dom
import { act, createElement as h, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Modal } from './Modal'
// The window's strings, in English, as when Hubbub starts
import '@renderer/i18n'

// React's act() outside a test renderer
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

const key = (k: string, shift = false): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })
  act(() => void (document.activeElement ?? document.body).dispatchEvent(e))
  return e
}
const active = (): string | null =>
  (document.activeElement as HTMLElement | null)?.getAttribute('data-t') ??
  document.activeElement?.tagName ??
  null

/** A page with an opener button that opens a dialog with two fields and a button, and one inside it */
function Page({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  const [inner, setInner] = useState(false)
  return h(
    'div',
    null,
    h('button', { 'data-t': 'opener', onClick: () => setOpen(true) }, 'Open'),
    open &&
      h(Modal, {
        title: 'Rename',
        onClose: () => {
          onClose?.()
          setOpen(false)
        },
        footer: h('button', { 'data-t': 'save' }, 'Save'),
        children: [
          h('p', { key: 'p', className: 'modal-text' }, 'Give it a new name.'),
          h('input', { key: 'name', 'data-t': 'name' }),
          h('input', { key: 'hidden', 'data-t': 'hidden', type: 'hidden' }),
          h('button', { key: 'more', 'data-t': 'more', onClick: () => setInner(true) }, 'More'),
          inner &&
            h(Modal, {
              key: 'inner',
              title: 'Inner',
              onClose: () => setInner(false),
              children: h('input', { 'data-t': 'inner' })
            })
        ]
      })
  )
}

const openIt = (): void => {
  const opener = host.querySelector<HTMLButtonElement>('[data-t=opener]')!
  opener.focus()
  act(() => opener.click())
}

describe('Modal', () => {
  it('is a named, described, modal dialog that starts in its first field', () => {
    act(() => root.render(h(Page)))
    openIt()
    const dialog = document.querySelector('[role=dialog]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Rename')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Give it a new name.'
    )
    expect(active()).toBe('name')
  })

  it('keeps Tab inside, both ways round', () => {
    act(() => root.render(h(Page)))
    openIt()
    // Close button, name, More, Save: from Save on to the first, from the first back to Save
    document.querySelector<HTMLElement>('[data-t=save]')!.focus()
    expect(key('Tab').defaultPrevented).toBe(true)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close')
    expect(key('Tab', true).defaultPrevented).toBe(true)
    expect(active()).toBe('save')
    // In between, Tab is the browser's own
    document.querySelector<HTMLElement>('[data-t=name]')!.focus()
    expect(key('Tab').defaultPrevented).toBe(false)
  })

  it('closes on Escape and gives the focus back to its opener', () => {
    const onClose = vi.fn()
    act(() => root.render(h(Page, { onClose })))
    openIt()
    key('Escape')
    expect(onClose).toHaveBeenCalledOnce()
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(active()).toBe('opener')
  })

  it('nested: Escape closes only the top one, and the focus goes back into the one below', () => {
    const onClose = vi.fn()
    act(() => root.render(h(Page, { onClose })))
    openIt()
    const more = document.querySelector<HTMLButtonElement>('[data-t=more]')!
    more.focus()
    act(() => more.click())
    expect(document.querySelectorAll('[role=dialog]')).toHaveLength(2)
    expect(active()).toBe('inner')
    // Tab in the inner one stays there, and isn't taken by the outer one
    key('Tab')
    expect(document.querySelectorAll('[role=dialog]')[1].contains(document.activeElement)).toBe(true)
    key('Escape')
    expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(active()).toBe('more')
    key('Escape')
    expect(onClose).toHaveBeenCalledOnce()
    expect(active()).toBe('opener')
  })
})
