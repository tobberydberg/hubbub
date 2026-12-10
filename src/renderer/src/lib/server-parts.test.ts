import { describe, expect, it } from 'vitest'
import type { AccountInfo } from '@shared/ipc'
import type { TalkCapabilities } from '@shared/talk-types'
import { modeOrder } from './rail'
import {
  firstView,
  homeList,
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

describe('homeList', () => {
  it('Today, else Activity, else Follow up; none when all are off', () => {
    expect(homeList({})).toBe('today')
    expect(homeList({ today: false })).toBe('activity')
    expect(homeList({ today: false, activity: false })).toBe('followup')
    expect(homeList({ today: false, activity: false, followup: false })).toBeNull()
  })
})

describe('firstView', () => {
  const all = (): boolean => true
  it('a server with Talk opens on its conversations', () => {
    expect(firstView({ talk: true, features: {}, order: modeOrder([]), shows: all })).toBe('room')
  })
  it('without Talk, the first button opens Today', () => {
    expect(firstView({ talk: false, features: {}, order: modeOrder([]), shows: all })).toBe('today')
  })
  it('without Talk and without Today, the first part shown in the order of the bar', () => {
    const features = { today: false, activity: false, followup: false }
    expect(firstView({ talk: false, features, order: modeOrder([]), shows: all })).toBe('mail')
    // Mail and Calls aren't shown: Calendar is next in the usual order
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
  it('never Calls, and never a shortcut', () => {
    const features = { today: false, activity: false, followup: false }
    const order = ['calls', 'sc:x', 'deck']
    expect(firstView({ talk: false, features, order, shows: all })).toBe('deck')
  })
  it('none when the server shows nothing', () => {
    const features = { today: false, activity: false, followup: false }
    expect(firstView({ talk: false, features, order: modeOrder([]), shows: () => false })).toBeNull()
  })
})
