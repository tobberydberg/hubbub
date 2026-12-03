import { describe, expect, it } from 'vitest'
import { sidebarKey, sidebarPart } from './sidebar'

describe('sidebarPart', () => {
  it('gives the chat views the chat’s sidebar', () => {
    for (const v of ['room', 'threads', 'today', 'activity', 'followup'] as const)
      expect(sidebarPart(v)).toBe('chat')
  })
  it('keeps the other parts apart, a whiteboard with Files', () => {
    expect(sidebarPart('mail')).toBe('mail')
    expect(sidebarPart('calendar')).toBe('calendar')
    expect(sidebarPart('whiteboard')).toBe('files')
  })
  it('names the key per platform', () => {
    expect(sidebarKey(true)).toBe('⌘⇧D')
    expect(sidebarKey(false)).toBe('Ctrl+Shift+D')
  })
})
