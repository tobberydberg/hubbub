import { describe, expect, it } from 'vitest'
import { moveCard, placeOf } from './card-order'

describe('card order', () => {
  it('places cards by the order, unknown ones last', () => {
    expect(placeOf(['b', 'a'], 'a')).toBe(1)
    expect(placeOf(['b', 'a'], 'new')).toBe(2)
  })

  it('moves a card among those shown and keeps hidden ones in place', () => {
    const shown = ['meetings', 'waiting', 'notifications', 'tasks']
    expect(moveCard(shown, [], 'tasks', 0)).toEqual(['tasks', 'meetings', 'waiting', 'notifications'])
    expect(moveCard(shown, [], 'meetings', 9)).toEqual(['waiting', 'notifications', 'tasks', 'meetings'])
    // Invitations isn't shown now, and stays after waiting
    const order = ['meetings', 'waiting', 'invitations', 'notifications', 'tasks']
    expect(moveCard(shown, order, 'tasks', 1)).toEqual([
      'meetings',
      'tasks',
      'waiting',
      'invitations',
      'notifications'
    ])
  })
})
