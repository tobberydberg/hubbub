// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The window's strings, in English, as when Hubbub starts
import '@renderer/i18n'

vi.hoisted(() => {
  ;(window as unknown as { hubbub: { platform: string } }).hubbub = { platform: 'darwin' }
})
// The emoji picker, as a button elsewhere in the page (it's in a popover) that picks 🎉
vi.mock('../common/EmojiPopover', () => ({
  EmojiPopover: ({ onSelect }: { onSelect: (emoji: string) => void }) =>
    createPortal(h('button', { 'data-t': 'pick', onClick: () => onSelect('🎉') }, '🎉'), document.body)
}))

// The Smart Picker, as a button elsewhere in the page that picks a link
vi.mock('./SmartPicker', () => ({
  SmartPicker: ({ onPick }: { onPick: (url: string) => void }) =>
    createPortal(
      h('button', { 'data-t': 'link', onClick: () => onPick('https://cloud.example/f/42') }, 'link'),
      document.body
    )
}))
vi.mock('@renderer/sync/calendar-access', () => ({ calendarOn: () => true }))

const { MessageEditor } = await import('./MessageEditor')

// React's act() outside a test renderer
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let onSave: ReturnType<typeof vi.fn<(text: string) => void>>
let onCancel: ReturnType<typeof vi.fn<() => void>>
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  onSave = vi.fn()
  onCancel = vi.fn()
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const open = (initial: string): void =>
  act(() => root.render(h(MessageEditor, { accountId: 'a1', initial, onSave, onCancel })))
const field = (): HTMLTextAreaElement => host.querySelector('textarea')!
const button = (title: string): HTMLButtonElement => host.querySelector(`button[title="${title}"]`)!
const save = (): HTMLButtonElement => button('Save (Enter)')
/** After the frame where the selection is put back */
const frame = (): Promise<void> => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))

const type = (value: string): void => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(field(), value)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const press = (el: Element, key: string, mods: { shift?: boolean; meta?: boolean } = {}): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', {
    key,
    shiftKey: !!mods.shift,
    metaKey: !!mods.meta,
    bubbles: true,
    cancelable: true
  })
  act(() => void el.dispatchEvent(e))
  return e
}

describe('MessageEditor', () => {
  it('starts in the field, after the text, with Save off until something changes', () => {
    open('Hello there')
    expect(document.activeElement).toBe(field())
    expect(field().selectionStart).toBe(11)
    expect(save().disabled).toBe(true)
    type('Hello there!')
    expect(save().disabled).toBe(false)
    type('   ')
    expect(save().disabled).toBe(true)
  })

  it('formats the chosen text from the bar, as the message box does', async () => {
    open('make it loud')
    field().setSelectionRange(8, 12)
    act(() => button('Bold').click())
    expect(field().value).toBe('make it **loud**')
    await frame()
    expect([field().selectionStart, field().selectionEnd]).toEqual([10, 14])

    field().setSelectionRange(0, 0)
    act(() => button('Quote').click())
    expect(field().value).toBe('> make it **loud**')
    for (const [title, expected] of [
      ['Italic', '*italic*'],
      ['Strikethrough', '~~strikethrough~~'],
      ['Code', '`code`'],
      ['Link', '[text](url)'],
      ['Bulleted list', '- '],
      ['Numbered list', '1. ']
    ]) {
      type('')
      act(() => button(title).click())
      expect(field().value).toBe(expected)
    }
  })

  it('takes ⌘B and ⌘I in the field', () => {
    open('word')
    field().setSelectionRange(0, 4)
    expect(press(field(), 'b', { meta: true }).defaultPrevented).toBe(true)
    expect(field().value).toBe('**word**')
    field().setSelectionRange(2, 6)
    press(field(), 'i', { meta: true })
    expect(field().value).toBe('***word***')
  })

  it('saves on Enter, and Shift+Enter is a new line', () => {
    open('Helo')
    type('Hello')
    expect(press(field(), 'Enter', { shift: true }).defaultPrevented).toBe(false)
    expect(onSave).not.toHaveBeenCalled()
    expect(press(field(), 'Enter').defaultPrevented).toBe(true)
    expect(onSave).toHaveBeenCalledWith('Hello')
  })

  it('saves on Enter on the formatting bar too, and with the Save button', () => {
    open('Helo')
    type('Hello')
    press(button('Bold'), 'Enter')
    expect(onSave).toHaveBeenCalledWith('Hello')
    expect(field().value).toBe('Hello')
    act(() => save().click())
    expect(onSave).toHaveBeenCalledTimes(2)
  })

  it('doesn’t save what is empty, and only closes what is unchanged', () => {
    open('Same')
    press(field(), 'Enter')
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledTimes(1)
    type('')
    press(field(), 'Enter')
    expect(onSave).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('cancels on Esc, from the field or the bar, and with the Cancel button', () => {
    open('Hi')
    type('Hi!')
    expect(press(field(), 'Escape').defaultPrevented).toBe(true)
    press(button('Italic'), 'Escape')
    act(() => button('Cancel (Esc)').click())
    expect(onCancel).toHaveBeenCalledTimes(3)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('names Cancel and Save with their keys', () => {
    open('Hi')
    expect(button('Cancel (Esc)').getAttribute('aria-label')).toBe('Cancel editing')
    expect(button('Cancel (Esc)').getAttribute('aria-keyshortcuts')).toBe('Escape')
    expect(save().getAttribute('aria-label')).toBe('Save the changes')
    expect(save().getAttribute('aria-keyshortcuts')).toBe('Enter')
  })

  it('puts an emoji where the caret is, and leaves keys in the picker to the picker', async () => {
    open('Well done')
    field().setSelectionRange(4, 4)
    act(() => button('Emoji').click())
    const pick = document.querySelector<HTMLButtonElement>('[data-t=pick]')!
    press(pick, 'Escape')
    press(pick, 'Enter')
    expect(onCancel).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
    act(() => pick.click())
    expect(field().value).toBe('Well🎉 done')
    await frame()
    expect(field().selectionStart).toBe(6)
  })

  it('says Cancel and Save on its buttons', () => {
    open('Hello')
    expect(button('Cancel (Esc)').textContent).toContain('Cancel')
    expect(save().textContent).toContain('Save')
  })

  it('has Smart Picker and Offer times, and puts a picked link where the caret is', () => {
    open('See this')
    expect(button('Offer times (free times from your calendar)')).toBeTruthy()
    act(() => button('Insert a link from Nextcloud (Smart Picker)').click())
    act(() => document.querySelector<HTMLButtonElement>('[data-t=link]')!.click())
    expect(field().value).toBe('See this https://cloud.example/f/42 ')
  })
})
