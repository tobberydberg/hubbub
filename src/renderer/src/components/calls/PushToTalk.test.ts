import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/calls/call', () => ({ setMuted: vi.fn() }))
vi.mock('@renderer/store/call', () => ({ useCall: vi.fn() }))
vi.mock('@renderer/store/prefs', () => ({ usePrefs: vi.fn() }))

import { typing } from './PushToTalk'

// An element as the call's own window has it: not of the main window's HTMLElement
const element = (matches: boolean, isContentEditable = false) => ({
  nodeType: 1,
  isContentEditable,
  closest: (selector: string) => (matches && selector.includes('textarea') ? {} : null)
})

describe('typing', () => {
  it('knows the message box and other fields of another window', () => {
    expect(typing(element(true) as unknown as EventTarget)).toBe(true)
    expect(typing(element(false, true) as unknown as EventTarget)).toBe(true)
  })

  it('is nothing for the rest of the call window, or no element', () => {
    expect(typing(element(false) as unknown as EventTarget)).toBe(false)
    expect(typing(null)).toBe(false)
    expect(typing({ nodeType: 9 } as unknown as EventTarget)).toBe(false)
  })
})
