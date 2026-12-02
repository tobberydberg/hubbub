import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '@shared/talk-types'
import { callsFrom, durationOf } from './call-log'

let next = 1
const sys = (
  systemMessage: string,
  actorId: string,
  timestamp: number,
  message = '',
  messageParameters = {}
): ChatMessage =>
  ({
    id: next++,
    token: 't',
    actorType: 'users',
    actorId,
    actorDisplayName: actorId === 'alice' ? 'Alice' : actorId === 'bob' ? 'Bob' : 'Carol',
    timestamp,
    message,
    messageParameters,
    systemMessage,
    messageType: 'system'
  }) as unknown as ChatMessage

const bob = { id: 'bob', name: 'Bob' }

describe('callsFrom', () => {
  it('reads a one-to-one call you made, answered and not', () => {
    const msgs = [
      sys('call_started', 'alice', 100, 'Outgoing call'),
      sys('call_joined', 'bob', 103),
      sys('call_left', 'alice', 112),
      sys('call_ended', 'bob', 113, 'Call ended (Duration 0:13)'),
      sys('call_started', 'alice', 200, 'Outgoing call'),
      sys('call_tried', 'alice', 209, 'Unanswered call', { user: { type: 'user', id: 'bob', name: 'Bob' } })
    ]
    expect(callsFrom(msgs, 't', 'alice', bob)).toEqual([
      expect.objectContaining({ direction: 'outgoing', startedAt: 100, duration: 13, people: [bob] }),
      expect.objectContaining({ direction: 'unanswered', startedAt: 200, people: [bob] })
    ])
  })

  it('tells calls to you, answered and missed', () => {
    const msgs = [
      sys('call_started', 'bob', 100),
      sys('call_joined', 'alice', 104),
      sys('call_ended', 'alice', 160, 'Call ended (Duration 1:00)'),
      sys('call_started', 'bob', 300),
      sys('call_missed', 'bob', 320, 'You missed a call from {user}')
    ]
    expect(callsFrom(msgs, 't', 'alice', bob)).toEqual([
      expect.objectContaining({ direction: 'incoming', duration: 60, startedBy: bob, people: [bob] }),
      expect.objectContaining({ direction: 'missed', startedAt: 300, people: [bob] })
    ])
  })

  it('reads group calls by who took part', () => {
    const users = {
      user1: { type: 'user', id: 'bob', name: 'Bob' },
      user2: { type: 'user', id: 'carol', name: 'Carol' }
    }
    const msgs = [
      sys('call_started', 'bob', 100),
      sys(
        'call_ended_everyone',
        'bob',
        3823,
        'Call with {user1} and {user2} ended (Duration 1:02:03)',
        users
      ),
      sys('call_started', 'carol', 5000),
      sys('call_joined', 'alice', 5001),
      sys('call_ended', 'carol', 5100, 'Call with {user1} and {user2} ended (Duration 1:40)', {
        user1: { type: 'user', id: 'alice', name: 'Alice' },
        user2: { type: 'user', id: 'carol', name: 'Carol' }
      })
    ]
    const [first, second] = callsFrom(msgs, 't', 'alice')
    expect(first).toMatchObject({
      direction: 'missed',
      duration: 3723,
      people: [bob, { id: 'carol', name: 'Carol' }]
    })
    expect(second).toMatchObject({
      direction: 'incoming',
      duration: 100,
      people: [{ id: 'carol', name: 'Carol' }]
    })
  })

  it('reads durations', () => {
    expect(durationOf('Call ended (Duration 0:13)')).toBe(13)
    expect(durationOf('Call with x ended (Duration 2:03:04)')).toBe(7384)
    expect(durationOf('Call ended')).toBeUndefined()
  })
})
