import { describe, expect, it } from 'vitest'
import type { Participant } from '@shared/talk-types'
import { memberFor, whoIs } from './people'

const member = (partial: Partial<Participant>): Participant => ({
  attendeeId: 1,
  actorType: 'users',
  actorId: 'alice',
  displayName: 'Alice Andersson',
  participantType: 3,
  inCall: 0,
  ...partial
})

const alice = member({ sessionIds: ['nc-alice'] })
const guest = member({
  attendeeId: 2,
  actorType: 'guests',
  actorId: 'f1e2d3c4b5',
  displayName: 'Visitor',
  sessionIds: ['nc-guest']
})
const members = [alice, guest]

describe('memberFor', () => {
  it('finds the participant by the Nextcloud session behind the call session', () => {
    expect(memberFor(members, 'nc-guest')).toBe(guest)
  })

  it('falls back to the actor when the session is not in the list yet', () => {
    expect(memberFor(members, 'nc-new', { actorType: 'users', actorId: 'alice' })).toBe(alice)
    expect(memberFor(members, 'nc-new')).toBeUndefined()
  })
})

describe('whoIs', () => {
  it('takes the user and name from the conversation, before the signaling server says who joined', () => {
    // An update of the signaling server: its own session id, the actor, no name
    const update = { actorType: 'users', actorId: 'a1b2c3-uuid-like', nextcloudSessionId: 'nc-x' }
    const list = [member({ actorId: 'a1b2c3-uuid-like', displayName: 'Bo Berg', sessionIds: ['nc-x'] })]
    expect(whoIs(update, undefined, list)).toEqual({ name: 'Bo Berg', userId: 'a1b2c3-uuid-like' })
  })

  it('matches by the session when the update has no actor', () => {
    expect(whoIs({ nextcloudSessionId: 'nc-alice' }, undefined, members)).toEqual({
      name: 'Alice Andersson',
      userId: 'alice'
    })
  })

  it('uses the Nextcloud session from the join when the update has none', () => {
    expect(whoIs({}, { ncSession: 'nc-alice' }, members)).toEqual({
      name: 'Alice Andersson',
      userId: 'alice'
    })
  })

  it('uses what the signaling server said when the list does not have them yet', () => {
    expect(whoIs({ userId: 'carl' }, { name: 'Carl C', userId: 'carl' }, [])).toEqual({
      name: 'Carl C',
      userId: 'carl'
    })
  })

  it('never shows a guest’s random actor id as their name, and gives them no user', () => {
    expect(whoIs({ actorType: 'guests', actorId: 'f1e2d3c4b5' }, undefined, [])).toEqual({
      name: 'Guest',
      userId: undefined
    })
    expect(whoIs({ actorType: 'guests', actorId: 'zz' }, undefined, [], 'Kim')).toEqual({
      name: 'Kim',
      userId: undefined
    })
    expect(whoIs({ nextcloudSessionId: 'nc-guest' }, undefined, members)).toEqual({
      name: 'Visitor',
      userId: undefined
    })
  })

  it('keeps a user’s id even without a name, so their own picture shows', () => {
    expect(whoIs({ actorType: 'users', actorId: 'dana' }, undefined, [])).toEqual({
      name: 'dana',
      userId: 'dana'
    })
  })
})
