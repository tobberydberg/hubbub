import { t } from '@renderer/i18n'
import type { Participant } from '@shared/talk-types'
import type { CallUpdate } from './signaling'

// Who someone in a call is. The signaling server names them by a session of its own; the conversation's
// list of participants (what the sidebar and the member list show) says which user and name go with the
// Nextcloud session behind it. Updates can arrive before the signaling server has said who joined, so
// everything known is put together here rather than taking the first string at hand.

/** What the signaling server said when the session joined the conversation */
export interface JoinedAs {
  name?: string
  userId?: string
  /** The Nextcloud session behind it */
  ncSession?: string
}

/** The participant of the conversation behind a call session, if the list has it */
export function memberFor(
  members: readonly Participant[],
  ncSession: string | undefined,
  actor?: { actorType?: string; actorId?: string }
): Participant | undefined {
  if (ncSession) {
    const bySession = members.find((m) => m.sessionIds?.includes(ncSession))
    if (bySession) return bySession
  }
  if (actor?.actorType && actor.actorId)
    return members.find((m) => m.actorType === actor.actorType && m.actorId === actor.actorId)
  return undefined
}

/**
 * The user and name of a call session. A user's own picture and name come from their user id, so a
 * missing one is looked up; Hubbub's initials are only for those who have no user (guests).
 */
export function whoIs(
  update: Pick<CallUpdate, 'userId' | 'actorType' | 'actorId' | 'displayName' | 'nextcloudSessionId'>,
  joined: JoinedAs | undefined,
  members: readonly Participant[],
  /** A name the person gave themselves in the call (guests) */
  nick?: string
): { name: string; userId?: string } {
  const member = memberFor(members, update.nextcloudSessionId ?? joined?.ncSession, update)
  const userId =
    update.userId ||
    joined?.userId ||
    (member?.actorType === 'users' ? member.actorId : undefined) ||
    (update.actorType === 'users' ? update.actorId : undefined) ||
    undefined
  const name =
    member?.displayName ||
    joined?.name ||
    update.displayName ||
    nick ||
    // Without anything better, a user's id; a guest's actor id is a random string, never a name
    userId ||
    t('notices:call.guest')
  return { name, userId }
}
