import { describe, expect, it } from 'vitest'
import type { AccountInfo } from '@shared/ipc'
import type { TalkCapabilities } from '@shared/talk-types'
import { modeOrder } from './rail'
import {
  activityPlace,
  activityPlaces,
  firstView,
  isActivityPlace,
  needsTalk,
  serverHasTalk,
  serverHasUserStatus,
  viewNeedsTalk
} from './server-parts'

const info = (talk?: boolean): AccountInfo => ({
  id: 'a',
  serverUrl: 'https://cloud.example.com',
  loginName: 'u',
  userId: 'u',
  displayName: 'U',
  label: 'Work',
  color: '#000000',
  ...(talk === undefined ? {} : { talk })
})
const caps = (extra: Partial<TalkCapabilities> = {}): TalkCapabilities => ({
  features: [],
  config: {},
  ...extra
})

describe('serverHasTalk', () => {
  it('follows what the server said when it connected', () => {
    expect(serverHasTalk({ info: info(true), caps: caps({ talk: false }) })).toBe(false)
    expect(serverHasTalk({ info: info(false), caps: caps({ talk: true }) })).toBe(true)
  })
  it('before it connected, what it had at sign-in', () => {
    expect(serverHasTalk({ info: info(false) })).toBe(false)
    expect(serverHasTalk({ info: info(true) })).toBe(true)
  })
  it('servers from before this was known have Talk (Hubbub needed it then)', () => {
    expect(serverHasTalk({ info: info() })).toBe(true)
    expect(serverHasTalk({ info: info(), caps: caps() })).toBe(true)
  })
  it('an unknown server has nothing', () => {
    expect(serverHasTalk(undefined)).toBe(false)
  })
})

describe('serverHasUserStatus', () => {
  it('only a server that said so has none', () => {
    expect(serverHasUserStatus({ caps: caps({ userStatus: false }) })).toBe(false)
    expect(serverHasUserStatus({ caps: caps({ userStatus: true }) })).toBe(true)
    expect(serverHasUserStatus({ caps: caps() })).toBe(true)
    expect(serverHasUserStatus({})).toBe(true)
  })
})

describe('what needs Talk', () => {
  it('threads and the list of calls are Talk’s; the rest is not', () => {
    expect(needsTalk('threads')).toBe(true)
    expect(needsTalk('calls')).toBe(true)
    for (const id of ['today', 'activity', 'followup', 'files', 'mail', 'calendar', 'notes'] as const)
      expect(needsTalk(id)).toBe(false)
  })
  it('a conversation, Threads and Calls are Talk’s views', () => {
    expect(viewNeedsTalk('room')).toBe(true)
    expect(viewNeedsTalk('threads')).toBe(true)
    expect(viewNeedsTalk('calls')).toBe(true)
    for (const v of ['today', 'activity', 'followup', 'files', 'calendar', 'mail', 'deck'] as const)
      expect(viewNeedsTalk(v)).toBe(false)
  })
})

describe('Activity’s places', () => {
  it('the feed, Follow up and Calls, those switched on, Calls only with Talk', () => {
    expect(activityPlaces({}, true)).toEqual(['activity', 'followup', 'calls'])
    expect(activityPlaces({}, false)).toEqual(['activity', 'followup'])
    expect(activityPlaces({ activity: false, calls: false }, true)).toEqual(['followup'])
    expect(activityPlaces({ activity: false, followup: false }, false)).toEqual([])
  })
  it('opens where it was last while that shows, else at its first place', () => {
    expect(activityPlace({}, true)).toBe('activity')
    expect(activityPlace({}, true, 'calls')).toBe('calls')
    expect(activityPlace({}, false, 'calls')).toBe('activity')
    expect(activityPlace({ activity: false }, true, 'activity')).toBe('followup')
    expect(activityPlace({ activity: false, followup: false, calls: false }, true)).toBeNull()
  })
  it('knows its views', () => {
    for (const v of ['activity', 'followup', 'calls']) expect(isActivityPlace(v)).toBe(true)
    for (const v of ['today', 'room', 'files']) expect(isActivityPlace(v)).toBe(false)
  })
})

describe('firstView', () => {
  const all = (): boolean => true
  it('a server with Talk opens on its conversations', () => {
    expect(firstView({ talk: true, features: {}, order: modeOrder([]), shows: all })).toBe('room')
  })
  it('without Talk, it opens on Today, the first button', () => {
    expect(firstView({ talk: false, features: {}, order: modeOrder([]), shows: all })).toBe('today')
  })
  it('without Talk and Today, on the first part in the order, Activity at its first place', () => {
    const features = { today: false }
    expect(firstView({ talk: false, features, order: ['activity', 'mail'], shows: all })).toBe('activity')
    expect(
      firstView({ talk: false, features: { today: false, activity: false }, order: ['activity'], shows: all })
    ).toBe('followup')
    expect(firstView({ talk: false, features, order: modeOrder([]), shows: all })).toBe('mail')
  })
  it('without Talk and without Today, the first part shown in the order of the bar', () => {
    const features = { today: false, activity: false, followup: false }
    expect(firstView({ talk: false, features, order: modeOrder([]), shows: all })).toBe('mail')
    // Mail isn't shown: Calendar is next in the usual order
    expect(
      firstView({
        talk: false,
        features,
        order: modeOrder([]),
        shows: (m) => m !== 'mail'
      })
    ).toBe('calendar')
    // Files dragged to the top
    expect(
      firstView({ talk: false, features, order: modeOrder(['files', 'chat', 'mail']), shows: all })
    ).toBe('files')
  })
  it('never the chat, and never a shortcut', () => {
    const features = { today: false, activity: false, followup: false }
    const order = ['chat', 'sc:x', 'deck']
    expect(firstView({ talk: false, features, order, shows: all })).toBe('deck')
  })
  it('none when the server shows nothing', () => {
    const features = { today: false, activity: false, followup: false }
    expect(firstView({ talk: false, features, order: modeOrder([]), shows: () => false })).toBeNull()
  })
})
