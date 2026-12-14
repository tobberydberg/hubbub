import { describe, expect, it } from 'vitest'
import {
  INCOMING_WIDTH,
  incomingHead,
  incomingWindowHeight,
  incomingWindowPosition,
  incomingWindowWanted
} from './incoming-window'

describe('incomingWindowWanted', () => {
  const base = { style: 'window' as const, ringing: 1, mainFocused: false, closedByHand: false }
  it('shows while a call rings and Hubbub is not in front', () => {
    expect(incomingWindowWanted(base)).toBe(true)
  })
  it('leaves it to the popup in Hubbub while Hubbub has the focus', () => {
    expect(incomingWindowWanted({ ...base, mainFocused: true })).toBe(false)
  })
  it('never shows without a ringing call, as a notification only, or closed by hand', () => {
    expect(incomingWindowWanted({ ...base, ringing: 0 })).toBe(false)
    expect(incomingWindowWanted({ ...base, style: 'notification' })).toBe(false)
    expect(incomingWindowWanted({ ...base, closedByHand: true })).toBe(false)
  })
  it('takes a stored value it does not know for the default, the window', () => {
    expect(incomingWindowWanted({ ...base, style: 'popup' as 'window' })).toBe(true)
  })
})

describe('incomingHead', () => {
  it('says who is calling you, a call started in a channel, or how many', () => {
    expect(incomingHead(1, true)).toBe('incoming')
    expect(incomingHead(1, false)).toBe('started')
    expect(incomingHead(2, false)).toBe('count')
  })
})

describe('incomingWindowHeight', () => {
  it('fits one call with its big buttons, and several in rows up to four', () => {
    expect(incomingWindowHeight(1)).toBe(146)
    expect(incomingWindowHeight(2)).toBe(146)
    expect(incomingWindowHeight(3)).toBe(202)
    expect(incomingWindowHeight(4)).toBe(258)
    expect(incomingWindowHeight(9)).toBe(258)
  })
})

describe('incomingWindowPosition', () => {
  const screen = { availLeft: 0, availTop: 25, availWidth: 1440, availHeight: 875 }
  const corner = { x: 1440 - INCOMING_WIDTH - 24, y: 49 }
  it('opens in the top right corner', () => {
    expect(incomingWindowPosition(screen, null, null, 146)).toEqual(corner)
  })
  it('opens where it was last put, also on another screen', () => {
    expect(incomingWindowPosition(screen, { x: -900, y: 300 }, null, 146)).toEqual({ x: -900, y: 300 })
  })
  it('goes below the Reminders window in the same corner', () => {
    const reminders = { x: corner.x, y: 49, width: 360, height: 162 }
    expect(incomingWindowPosition(screen, null, reminders, 146)).toEqual({ x: corner.x, y: 219 })
  })
  it('goes over a Reminders window too tall to go below, keeping its header in sight', () => {
    const reminders = { x: corner.x, y: 49, width: 360, height: 720 }
    expect(incomingWindowPosition(screen, null, reminders, 146)).toEqual({ x: corner.x, y: 93 })
  })
  it('stays in the corner when the Reminders window was put elsewhere', () => {
    const reminders = { x: 100, y: 400, width: 360, height: 162 }
    expect(incomingWindowPosition(screen, null, reminders, 146)).toEqual(corner)
  })
})
