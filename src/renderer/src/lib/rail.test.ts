import { describe, expect, it } from 'vitest'
import { modeOrder } from './rail'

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
      'assistant'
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
      'assistant'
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
      'assistant'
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
      'assistant'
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
      'sc:b'
    ])
  })
})
