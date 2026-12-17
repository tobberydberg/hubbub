import { describe, expect, it } from 'vitest'
import { newSection, noSidebar, sidebarKey, sidebarPart } from './sidebar'

describe('sidebarPart', () => {
  it('gives the chat views the chat’s sidebar', () => {
    for (const v of ['room', 'threads', 'today'] as const) expect(sidebarPart(v)).toBe('chat')
  })
  it('gives the activity feed, Follow up and Calls Activity’s sidebar', () => {
    for (const v of ['activity', 'followup', 'calls'] as const) expect(sidebarPart(v)).toBe('activity')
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

describe('newSection', () => {
  it('gives each part its own New button', () => {
    for (const v of ['mail', 'calendar', 'tasks', 'notes', 'deck', 'contacts', 'files', 'assistant'] as const)
      expect(newSection(v)).toBe(v)
  })
  it('gives a whiteboard and a document Files’ New menu', () => {
    expect(newSection('whiteboard')).toBe('files')
    expect(newSection('office')).toBe('files')
  })
  it('gives the chat views, the calls list and a page the chat’s + menu', () => {
    for (const v of ['room', 'threads', 'today', 'activity', 'followup', 'calls', 'page'] as const)
      expect(newSection(v)).toBe('chat')
  })
})

describe('noSidebar', () => {
  it('leaves Today without a sidebar, and every other part with one', () => {
    expect(noSidebar('today')).toBe(true)
    for (const v of ['room', 'threads', 'unread', 'mail', 'calendar', 'activity', 'files'] as const)
      expect(noSidebar(v)).toBe(false)
  })
})
