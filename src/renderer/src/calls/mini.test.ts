import { describe, expect, it } from 'vitest'
import type { CallParticipant } from '@renderer/store/call'
import { defaultMiniPosition, miniDismissalOver, miniSpeaker, miniWanted, type Surfaces } from './mini'

const base: Surfaces = {
  enabled: true,
  inCall: true,
  mainFocused: true,
  poppedOut: false,
  popoutShown: false,
  popoutFocused: false,
  dismissed: false
}

describe('miniWanted', () => {
  it('stays away while Hubbub has the focus', () => {
    expect(miniWanted(base)).toBe(false)
  })
  it('shows when Hubbub is hidden, minimised or behind another app', () => {
    expect(miniWanted({ ...base, mainFocused: false })).toBe(true)
  })
  it('never shows outside a call, switched off, or closed by hand', () => {
    expect(miniWanted({ ...base, mainFocused: false, inCall: false })).toBe(false)
    expect(miniWanted({ ...base, mainFocused: false, enabled: false })).toBe(false)
    expect(miniWanted({ ...base, mainFocused: false, dismissed: true })).toBe(false)
  })
  it('shows while the popped-out call is on screen but another app has the focus', () => {
    // Partly visible behind another app, or on another screen
    expect(miniWanted({ ...base, mainFocused: false, poppedOut: true, popoutShown: true })).toBe(true)
    expect(miniWanted({ ...base, mainFocused: false, poppedOut: true, popoutShown: false })).toBe(true)
  })
  it('stays away while the popped-out call has the focus', () => {
    expect(
      miniWanted({ ...base, mainFocused: false, poppedOut: true, popoutShown: true, popoutFocused: true })
    ).toBe(false)
  })
  it('stays away with the main window in front while the popped-out call is on screen', () => {
    expect(miniWanted({ ...base, poppedOut: true, popoutShown: true })).toBe(false)
  })
  it('shows when the popped-out call is minimised, also with the main window in front', () => {
    expect(miniWanted({ ...base, poppedOut: true, popoutShown: false })).toBe(true)
    expect(miniWanted({ ...base, poppedOut: true, popoutShown: false, popoutFocused: true })).toBe(false)
  })
  it('stays hidden by hand also with the popped-out call behind another app', () => {
    expect(
      miniWanted({ ...base, mainFocused: false, poppedOut: true, popoutShown: true, dismissed: true })
    ).toBe(false)
  })
})

describe('miniDismissalOver', () => {
  it('ends when the main window or the popped-out call has the focus', () => {
    expect(miniDismissalOver({ mainFocused: true, popoutFocused: false })).toBe(true)
    expect(miniDismissalOver({ mainFocused: false, popoutFocused: true })).toBe(true)
  })
  it('lasts while another app has the focus', () => {
    expect(miniDismissalOver({ mainFocused: false, popoutFocused: false })).toBe(false)
  })
})

const person = (id: string, patch: Partial<CallParticipant> = {}): CallParticipant => ({
  sessionId: id,
  name: id,
  inCall: 7,
  muted: false,
  videoOn: false,
  speaking: false,
  connected: true,
  joinedAt: 0,
  lastSpokeAt: 0,
  handRaisedAt: 0,
  screen: false,
  screenSince: 0,
  streamVersion: 0,
  ...patch
})

describe('miniSpeaker', () => {
  it('shows whoever is talking', () => {
    const list = [person('a', { lastSpokeAt: 50 }), person('b', { speaking: true, lastSpokeAt: 10 })]
    expect(miniSpeaker(list)?.sessionId).toBe('b')
  })
  it('then whoever talked last', () => {
    expect(miniSpeaker([person('a', { lastSpokeAt: 5 }), person('b', { lastSpokeAt: 9 })])?.sessionId).toBe(
      'b'
    )
  })
  it('then whoever joined first', () => {
    expect(miniSpeaker([person('a', { joinedAt: 9 }), person('b', { joinedAt: 2 })])?.sessionId).toBe('b')
  })
  it('is nobody when you are alone', () => {
    expect(miniSpeaker([])).toBeNull()
  })
})

describe('defaultMiniPosition', () => {
  it('opens in the bottom right corner of the screen', () => {
    const screen = { availLeft: 0, availTop: 25, availWidth: 1440, availHeight: 875 }
    expect(defaultMiniPosition(screen, 320, 228)).toEqual({ x: 1096, y: 648 })
  })
  it('works on a second screen to the left', () => {
    const screen = { availLeft: -1920, availTop: 0, availWidth: 1920, availHeight: 1040 }
    expect(defaultMiniPosition(screen, 320, 228)).toEqual({ x: -344, y: 788 })
  })
})
