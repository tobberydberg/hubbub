import { describe, expect, it } from 'vitest'
import {
  barSplit,
  dockRoom,
  dockSplit,
  DOCK_INSET,
  foldCalls,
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
  const usual = [
    'today',
    'chat',
    'mail',
    'calendar',
    'activity',
    'contacts',
    'files',
    'notes',
    'tasks',
    'deck',
    'assistant'
  ]

  it('keeps the usual order until changed: Today first, Activity after Calendar', () => {
    expect(modeOrder([])).toEqual(usual)
  })

  it('follows the order chosen, placing new parts after their usual neighbour', () => {
    expect(modeOrder(['files', 'chat', 'notes'])).toEqual([
      'today',
      'files',
      'chat',
      'mail',
      'calendar',
      'activity',
      'contacts',
      'notes',
      'tasks',
      'deck',
      'assistant'
    ])
    expect(modeOrder(['whatever', 'files', 'files'])).toEqual(usual)
  })

  it('puts Today first in an order chosen before it was on the bar, and leaves Calls out', () => {
    expect(
      modeOrder(['chat', 'mail', 'calls', 'calendar', 'contacts', 'files', 'notes', 'assistant', 'activity'])
    ).toEqual([
      'today',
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
      'today',
      'sc:a',
      ...usual.slice(1),
      'sc:b'
    ])
  })
})

describe('foldCalls', () => {
  const before = [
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
  ]

  it('gives Activity the place Calls had, on the bar', () => {
    expect(foldCalls({ railOrder: before, railMore: [], railPlaced: [] })).toEqual({
      railOrder: [
        'chat',
        'mail',
        'activity',
        'calendar',
        'contacts',
        'files',
        'notes',
        'tasks',
        'deck',
        'assistant'
      ],
      railMore: [],
      railPlaced: []
    })
  })

  it('puts Activity under More when Calls was there', () => {
    expect(foldCalls({ railOrder: [], railMore: ['notes', 'calls'], railPlaced: [] })).toEqual({
      railOrder: [],
      railMore: ['notes', 'activity'],
      railPlaced: []
    })
  })

  it('keeps Activity where you placed it, and Calls goes', () => {
    const order = ['activity', 'chat', 'mail', 'calls', 'calendar']
    expect(foldCalls({ railOrder: order, railMore: ['calls'], railPlaced: ['activity'] })).toEqual({
      railOrder: ['activity', 'chat', 'mail', 'calendar'],
      railMore: [],
      railPlaced: []
    })
  })

  it('has nothing to fold once Calls is gone', () => {
    expect(foldCalls({ railOrder: [], railMore: [], railPlaced: [] })).toBeNull()
    expect(
      foldCalls({ railOrder: ['activity', 'chat'], railMore: ['mail'], railPlaced: ['activity'] })
    ).toBeNull()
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

  it('puts nothing under More at first, and Activity under More and back like any other', () => {
    const withActivity = [...shown, 'activity']
    expect(barSplit(withActivity, underMore([], []))).toEqual({ bar: withActivity, more: [] })
    const out = placeMore([], [], 'activity', true)
    expect(out).toEqual({ railMore: ['activity'], railPlaced: [] })
    expect(barSplit(withActivity, underMore(out.railMore, out.railPlaced)).more).toEqual(['activity'])
    expect(placeMore(out.railMore, out.railPlaced, 'activity', false)).toEqual({
      railMore: [],
      railPlaced: []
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

  it('keeps those kept under More there, wherever they are in the order', () => {
    const shown = ['chat', 'mail', 'later', 'calendar']
    expect(dockSplit(shown, 10, ['later'])).toEqual({ dock: ['chat', 'mail', 'calendar'], more: ['later'] })
    expect(dockSplit(shown, 3, ['later'])).toEqual({ dock: ['chat', 'mail'], more: ['later', 'calendar'] })
    // None is now: Activity started there until Calls folded into it
    expect(keptUnderMore([])).toEqual([])
    expect(dockSplit(shown, 10, keptUnderMore([]))).toEqual({ dock: shown, more: [] })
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
