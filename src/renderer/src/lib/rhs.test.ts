import { describe, expect, it } from 'vitest'
import type { RhsState } from '@renderer/store/app'
import { placeRhs, rhsForRoom, rhsGone, type RhsPlace } from './rhs'

const thread: RhsState = { type: 'thread', accountId: 'a', token: 'one', rootId: 7 }

describe('the right-hand panel on another conversation', () => {
  it('keeps a thread, search results and reminders', () => {
    expect(rhsForRoom(thread, 'a', 'two')).toBe(thread)
    const search: RhsState = { type: 'search', accountId: 'a', query: 'x' }
    expect(rhsForRoom(search, 'a', 'two')).toBe(search)
  })

  it('moves the conversation’s own panels to the new one', () => {
    expect(rhsForRoom({ type: 'members', accountId: 'a', token: 'one' }, 'a', 'two')).toEqual({
      type: 'members',
      accountId: 'a',
      token: 'two'
    })
  })

  it('closes a summary of the other conversation', () => {
    expect(rhsForRoom({ type: 'summary', accountId: 'a', token: 'one' }, 'a', 'two')).toBeNull()
    expect(rhsForRoom({ type: 'summary', accountId: 'a', token: 'two' }, 'a', 'two')).not.toBeNull()
  })

  it('knows when its conversation is gone', () => {
    expect(rhsGone(thread, { one: {} })).toBe(false)
    expect(rhsGone(thread, { two: {} })).toBe(true)
    expect(rhsGone({ type: 'reminders', accountId: 'a' }, {})).toBe(false)
  })
})

describe('putting the chat’s panel away', () => {
  const place = (p: Partial<RhsPlace>): RhsPlace => ({
    rhs: null,
    chatRhs: {},
    activeAccountId: 'a',
    view: 'room',
    ...p
  })

  it('while Mail shows, and back with the chat', () => {
    const p = place({ rhs: thread, view: 'mail' })
    placeRhs(p)
    expect(p.rhs).toBeNull()
    expect(p.chatRhs.a).toBe(thread)
    p.view = 'room'
    placeRhs(p)
    expect(p.rhs).toBe(thread)
    expect(p.chatRhs).toEqual({})
  })

  it('per server', () => {
    const p = place({ rhs: thread, activeAccountId: 'b' })
    placeRhs(p)
    expect(p.rhs).toBeNull()
    expect(p.chatRhs.a).toBe(thread)
    p.activeAccountId = 'a'
    placeRhs(p)
    expect(p.rhs).toBe(thread)
  })

  it('leaves an event or a person, and what was opened since', () => {
    const event: RhsState = { type: 'event', accountId: 'a', eventId: 'e' }
    const p = place({ rhs: event, view: 'calendar' })
    placeRhs(p)
    expect(p.rhs).toBe(event)
    const person: RhsState = { type: 'person', accountId: 'a', name: 'Bob' }
    const q = place({ rhs: person, chatRhs: { a: thread } })
    placeRhs(q)
    expect(q.rhs).toBe(person)
    expect(q.chatRhs.a).toBe(thread)
  })
})
