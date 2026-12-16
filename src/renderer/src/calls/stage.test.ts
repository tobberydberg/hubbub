import { describe, expect, it } from 'vitest'
import { BOARD, pickStage, pinHolds, type StageInput } from './stage'

const none: StageInput = { pinned: null, screens: [], board: false, stageShows: 'board', people: ['a', 'b'] }

describe('pickStage without a pin', () => {
  it('shows nothing on the stage when nothing is shared (the speaker or the grid takes it)', () => {
    expect(pickStage(none)).toEqual({
      pin: null,
      screen: null,
      board: false,
      person: null,
      screenTiles: [],
      boardTile: false
    })
  })
  it('shows the newest screen, and the others as tiles', () => {
    const pick = pickStage({ ...none, screens: ['b:screen', 'a:screen', 'self:screen'] })
    expect(pick.screen).toBe('b:screen')
    expect(pick.screenTiles).toEqual(['a:screen', 'self:screen'])
  })
  it('shows the whiteboard, or the screen when you switched to it', () => {
    const both = { ...none, screens: ['a:screen'], board: true }
    expect(pickStage(both)).toMatchObject({ board: true, screen: 'a:screen', screenTiles: [] })
    expect(pickStage({ ...both, stageShows: 'screen' })).toMatchObject({ board: false, screen: 'a:screen' })
    expect(pickStage({ ...none, board: true })).toMatchObject({ board: true, screen: null })
  })
})

describe('pickStage with a pin', () => {
  it('holds a pinned screen there, whichever is newest', () => {
    const pick = pickStage({ ...none, pinned: 'a:screen', screens: ['b:screen', 'a:screen'] })
    expect(pick).toMatchObject({ pin: 'a:screen', screen: 'a:screen', screenTiles: ['b:screen'] })
  })
  it('holds a pinned screen over the whiteboard, which its switch offers', () => {
    const pick = pickStage({ ...none, pinned: 'a:screen', screens: ['a:screen'], board: true })
    expect(pick).toMatchObject({ screen: 'a:screen', board: false, boardTile: false })
  })
  it('holds the pinned whiteboard over a screen you switched to', () => {
    const pick = pickStage({
      ...none,
      pinned: BOARD,
      screens: ['a:screen'],
      board: true,
      stageShows: 'screen'
    })
    expect(pick).toMatchObject({ pin: BOARD, board: true, screen: 'a:screen', screenTiles: [] })
  })
  it('holds a pinned person, with the screens and the whiteboard as tiles', () => {
    const pick = pickStage({ ...none, pinned: 'a', screens: ['b:screen', 'self:screen'], board: true })
    expect(pick).toEqual({
      pin: 'a',
      screen: null,
      board: false,
      person: 'a',
      screenTiles: ['b:screen', 'self:screen'],
      boardTile: true
    })
  })
  it('lets go once what was pinned has gone', () => {
    expect(pickStage({ ...none, pinned: 'c' }).pin).toBeNull()
    expect(pickStage({ ...none, pinned: 'a:screen', screens: ['b:screen'] })).toMatchObject({
      pin: null,
      screen: 'b:screen'
    })
    expect(pickStage({ ...none, pinned: BOARD }).pin).toBeNull()
  })
})

describe('pinHolds', () => {
  it('holds for someone in the call, a screen shared or the whiteboard shown', () => {
    expect(pinHolds({ ...none, pinned: 'a' })).toBe(true)
    expect(pinHolds({ ...none, pinned: 'a:screen', screens: ['a:screen'] })).toBe(true)
    expect(pinHolds({ ...none, pinned: BOARD, board: true })).toBe(true)
  })
  it('doesn’t without a pin, or once it has gone', () => {
    expect(pinHolds(none)).toBe(false)
    expect(pinHolds({ ...none, pinned: 'gone' })).toBe(false)
    expect(pinHolds({ ...none, pinned: BOARD })).toBe(false)
  })
})
