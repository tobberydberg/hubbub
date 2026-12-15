import { describe, expect, it } from 'vitest'
import {
  barSplit,
  dockRoom,
  dockSplit,
  DOCK_INSET,
  intoDock,
  keptUnderMore,
  modeOrder,
  moveAmong,
  outOfDock,
  placeBy,
  placeMore,
  setUnderMore,
  topDockRoom,
  underMore
} from './rail'

describe('modeOrder', () => {
  it('keeps the usual order until changed', () => {
    expect(modeOrder([])).toEqual([
      'chat',
      'mail',
      'calls',
      'calendar',
      'contacts',
      'files',
      'notes',
      'tasks',
      'deck',
      'assistant',
      'activity'
    ])
  })

  it('follows the order chosen, placing new parts after their usual neighbour', () => {
    expect(modeOrder(['files', 'chat', 'notes'])).toEqual([
      'files',
      'chat',
      'mail',
      'calls',
      'calendar',
      'contacts',
      'notes',
      'tasks',
      'deck',
      'assistant',
      'activity'
    ])
    expect(modeOrder(['whatever', 'files', 'files'])).toEqual([
      'chat',
      'mail',
      'calls',
      'calendar',
      'contacts',
      'files',
      'notes',
      'tasks',
      'deck',
      'assistant',
      'activity'
    ])
  })

  it('puts a new part after its usual neighbour in an order chosen before it was there', () => {
    expect(modeOrder(['calls', 'chat', 'calendar', 'contacts', 'files', 'notes', 'assistant'])).toEqual([
      'calls',
      'chat',
      'mail',
      'calendar',
      'contacts',
      'files',
      'notes',
      'tasks',
      'deck',
      'assistant',
      'activity'
    ])
  })

  it('puts new shortcuts last and leaves removed ones out', () => {
    expect(modeOrder(['sc:a', 'chat', 'sc:gone'], ['a', 'b'])).toEqual([
      'sc:a',
      'chat',
      'mail',
      'calls',
      'calendar',
      'contacts',
      'files',
      'notes',
      'tasks',
      'deck',
      'assistant',
      'activity',
      'sc:b'
    ])
  })
})

describe('the bar and More', () => {
  const shown = ['chat', 'mail', 'calendar', 'files', 'notes', 'sc:a']

  it('shows everything on the bar until something is put under More', () => {
    expect(barSplit(shown, [])).toEqual({ bar: shown, more: [] })
  })

  it('keeps the order chosen on the bar and under More', () => {
    expect(barSplit(shown, ['sc:a', 'mail', 'gone'])).toEqual({
      bar: ['chat', 'calendar', 'files', 'notes'],
      more: ['mail', 'sc:a']
    })
  })

  it('puts a button under More and back on the bar', () => {
    expect(setUnderMore([], 'notes', true)).toEqual(['notes'])
    expect(setUnderMore(['notes'], 'notes', true)).toEqual(['notes'])
    expect(setUnderMore(['notes', 'deck'], 'notes', false)).toEqual(['deck'])
  })

  it('has Activity under More until it is placed on the bar, and back under More', () => {
    const withActivity = [...shown, 'activity']
    expect(barSplit(withActivity, underMore([], []))).toEqual({ bar: shown, more: ['activity'] })
    const out = placeMore([], [], 'activity', false)
    expect(out).toEqual({ railMore: [], railPlaced: ['activity'] })
    expect(barSplit(withActivity, underMore(out.railMore, out.railPlaced)).bar).toContain('activity')
    expect(placeMore(out.railMore, out.railPlaced, 'activity', true)).toEqual({
      railMore: [],
      railPlaced: []
    })
    // The others as before
    expect(placeMore(['mail'], ['activity'], 'notes', true)).toEqual({
      railMore: ['mail', 'notes'],
      railPlaced: ['activity']
    })
  })
})

describe('the dock', () => {
  it('has room for more buttons in a wider sidebar', () => {
    expect(dockRoom(240 - DOCK_INSET)).toBe(5)
    expect(dockRoom(300 - DOCK_INSET)).toBe(6)
    expect(dockRoom(480 - DOCK_INSET)).toBe(10)
    expect(dockRoom(0)).toBe(0)
    expect(dockRoom(-20)).toBe(0)
  })

  it('takes the first that fit, with More in the last place when they do not all fit', () => {
    const shown = ['chat', 'mail', 'calendar', 'calls', 'files', 'notes', 'tasks']
    expect(dockSplit(shown, 7)).toEqual({ dock: shown, more: [] })
    expect(dockSplit(shown, 10)).toEqual({ dock: shown, more: [] })
    expect(dockSplit(shown, 5)).toEqual({
      dock: ['chat', 'mail', 'calendar', 'calls'],
      more: ['files', 'notes', 'tasks']
    })
    expect(dockSplit(shown, 1)).toEqual({ dock: [], more: shown })
    expect(dockSplit(shown, 0)).toEqual({ dock: [], more: shown })
  })

  it('keeps Activity under More, wherever it is in the order, until it is placed in the dock', () => {
    const shown = ['chat', 'mail', 'activity', 'calendar']
    expect(dockSplit(shown, 10, keptUnderMore([]))).toEqual({
      dock: ['chat', 'mail', 'calendar'],
      more: ['activity']
    })
    expect(dockSplit(shown, 3, keptUnderMore([]))).toEqual({
      dock: ['chat', 'mail'],
      more: ['activity', 'calendar']
    })
    expect(dockSplit(shown, 10, keptUnderMore(['activity']))).toEqual({ dock: shown, more: [] })
  })

  it('in the top bar, fits a few in a narrow window and more in a wide one', () => {
    expect(topDockRoom(800)).toBe(2)
    expect(topDockRoom(1100)).toBe(6)
    expect(topDockRoom(2000)).toBe(8)
  })

  const order = ['chat', 'mail', 'calendar', 'calls', 'files', 'notes']
  const dock = ['chat', 'mail', 'calendar']
  const more = ['calls', 'files', 'notes']

  it('moves a button under More, the first there taking its place', () => {
    expect(outOfDock(order, 'mail', more)).toEqual(['chat', 'calendar', 'calls', 'mail', 'files', 'notes'])
    expect(outOfDock(order, 'calendar', more)).toEqual([
      'chat',
      'mail',
      'calls',
      'calendar',
      'files',
      'notes'
    ])
    expect(outOfDock(order, 'files', more)).toBeNull()
    expect(outOfDock(order, 'mail', [])).toBeNull()
  })

  it('moves a button into the dock, the last there going under More', () => {
    expect(intoDock(order, 'notes', dock)).toEqual(['chat', 'mail', 'notes', 'calendar', 'calls', 'files'])
    expect(intoDock(order, 'mail', dock)).toBeNull()
    expect(intoDock(order, 'files', [])).toEqual(['files', 'chat', 'mail', 'calendar', 'calls', 'notes'])
  })
})

describe('moving buttons', () => {
  const order = ['chat', 'mail', 'calls', 'calendar', 'files']

  it('places one before or after another', () => {
    expect(placeBy(order, 'files', 'mail', false)).toEqual(['chat', 'files', 'mail', 'calls', 'calendar'])
    expect(placeBy(order, 'chat', 'calls', true)).toEqual(['mail', 'calls', 'chat', 'calendar', 'files'])
    expect(placeBy(order, 'chat', 'chat', true)).toBe(order)
    expect(placeBy(order, 'chat', 'gone', true)).toBe(order)
  })

  it('moves one place among those shown with it, past ones not shown', () => {
    // Calls is switched off: Calendar goes up past it, to before Mail
    const shown = ['chat', 'mail', 'calendar', 'files']
    expect(moveAmong(order, 'calendar', shown, -1)).toEqual(['chat', 'calendar', 'mail', 'calls', 'files'])
    expect(moveAmong(order, 'mail', shown, 1)).toEqual(['chat', 'calls', 'calendar', 'mail', 'files'])
    expect(moveAmong(order, 'chat', shown, -1)).toBeNull()
    expect(moveAmong(order, 'files', shown, 1)).toBeNull()
    expect(moveAmong(order, 'calls', shown, 1)).toBeNull()
  })
})
