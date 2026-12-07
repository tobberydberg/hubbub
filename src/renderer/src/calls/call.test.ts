import { beforeEach, describe, expect, it, vi } from 'vitest'

// The call session against a fake server, signaling connection and media: what it does on the way in
// and out, without WebRTC.

class FakeTrack {
  enabled = true
  readyState: 'live' | 'ended' = 'live'
  contentHint = ''
  onended: (() => void) | null = null
  constructor(readonly kind: 'audio' | 'video') {}
  stop(): void {
    this.readyState = 'ended'
  }
}

class FakeStream {
  private readonly tracks: FakeTrack[]
  constructor(tracks: FakeTrack[] = []) {
    this.tracks = [...tracks]
  }
  getTracks = (): FakeTrack[] => this.tracks
  getAudioTracks = (): FakeTrack[] => this.tracks.filter((t) => t.kind === 'audio')
  getVideoTracks = (): FakeTrack[] => this.tracks.filter((t) => t.kind === 'video')
  addTrack = (t: FakeTrack): void => void this.tracks.push(t)
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (err: Error) => void
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (err: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  return {
    api: {} as Record<string, ReturnType<typeof vi.fn>>,
    signalings: [] as {
      closed: boolean
      connected: boolean
      on: {
        connection(state: string): void
        reset(): void
        message(from: string, data: unknown): void
        participants(update: { users: { sessionId: string; inCall: number }[] }): void
      }
      sent: { to: string; data: { type: string; [key: string]: unknown } }[]
    }[],
    links: [] as {
      roomType: string
      closed: boolean
      offers: number
      pc: { connectionState: string; onconnectionstatechange: (() => void) | null; replaced: unknown[] }
    }[],
    microphones: [] as unknown[],
    cameras: [] as unknown[],
    openMicrophone: null as null | (() => Promise<unknown>),
    openCamera: null as null | (() => Promise<unknown>),
    connect: null as null | (() => Promise<void>),
    badAnswer: false
  }
})

vi.mock('@renderer/api/talk', () => ({ talk: () => h.api }))
vi.mock('@renderer/sync/presence', () => ({
  presenceYielded: async () => undefined,
  holdPresence: () => undefined
}))
vi.mock('@renderer/sync/actions', () => ({ openRoom: () => undefined, sendMessage: async () => undefined }))
vi.mock('@renderer/sync/engine', () => ({ getSync: () => undefined }))
vi.mock('@renderer/sync/moderation', () => ({ canModerate: () => false }))
vi.mock('./rules', () => ({ callUnsupportedReason: () => null }))
vi.mock('./speaking', () => ({
  SpeakingDetector: class {
    stop(): void {}
  }
}))
vi.mock('./devices', () => ({
  openMicrophoneStream: async () => {
    const stream = await (h.openMicrophone?.() ?? new FakeStream([new FakeTrack('audio')]))
    h.microphones.push(stream)
    return stream
  },
  openCameraTrack: async () => {
    const track = await (h.openCamera?.() ?? new FakeTrack('video'))
    h.cameras.push(track)
    return track
  }
}))
vi.mock('./signaling', () => ({
  HpbSignaling: class {
    sessionId = 'me'
    features = ['mcu']
    closed = false
    connected = true
    sent: { to: string; data: unknown }[] = []
    constructor(
      _url: string,
      _settings: unknown,
      _refresh: unknown,
      readonly on: unknown
    ) {
      h.signalings.push(this as never)
    }
    connect = async (): Promise<string> => {
      await h.connect?.()
      return this.sessionId
    }
    joinRoom = async (): Promise<void> => undefined
    leaveRoom = (): void => undefined
    sendToSession = (to: string, data: unknown): void => {
      if (this.connected) this.sent.push({ to, data })
    }
    sendToRoom = (data: unknown): void => void this.sent.push({ to: 'room', data })
    sendControl = (): void => undefined
    close = async (): Promise<void> => void (this.closed = true)
  }
}))
vi.mock('./peer', () => ({
  iceServers: () => [],
  PeerLink: class {
    closed = false
    offers = 0
    pc = {
      connectionState: 'new',
      onconnectionstatechange: null as (() => void) | null,
      replaced: [] as unknown[],
      addTrack: () => ({ replaceTrack: async (t: unknown) => void this.pc.replaced.push(t) }),
      addTransceiver: () => ({
        sender: { replaceTrack: async (t: unknown) => void this.pc.replaced.push(t) }
      }),
      createDataChannel: () => ({ readyState: 'open', send: () => undefined, onopen: null })
    }
    constructor(
      readonly publisherId: string,
      readonly sid: string,
      readonly roomType: string,
      _ice: unknown,
      private readonly signal: (d: unknown) => void
    ) {
      h.links.push(this as never)
    }
    send = (type: string, payload?: unknown): void =>
      this.signal({ to: this.publisherId, sid: this.sid, roomType: this.roomType, type, payload })
    offer = async (): Promise<void> => {
      this.offers++
      this.send('offer', {})
    }
    acceptAnswer = async (): Promise<void> => {
      if (h.badAnswer) throw new Error('Failed to parse SessionDescription')
    }
    close = (): void => void (this.closed = true)
  }
}))

import { useApp } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { leaveCall, setVideo, shareScreen, startCall } from './call'

const setActive = vi.fn(async (_active: boolean) => undefined)
const tick = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

beforeEach(async () => {
  await leaveCall()
  await tick()
  h.signalings.length = h.links.length = h.microphones.length = h.cameras.length = 0
  h.openMicrophone = h.openCamera = h.connect = null
  setActive.mockClear()
  h.api = {
    signalingSettings: vi.fn(async () => ({
      signalingMode: 'external',
      server: 'https://hpb.example',
      stunservers: [],
      turnservers: []
    })),
    joinSession: vi.fn(async () => ({ ok: true, status: 200, data: { sessionId: 'nc-session' } })),
    leaveSession: vi.fn(async () => undefined),
    joinCall: vi.fn(async () => undefined),
    leaveCall: vi.fn(async () => undefined),
    participants: vi.fn(async () => [])
  }
  vi.stubGlobal('MediaStream', FakeStream)
  vi.stubGlobal('navigator', {
    mediaDevices: {
      enumerateDevices: async () => [{ kind: 'audioinput' }, { kind: 'videoinput' }],
      getDisplayMedia: async () => new FakeStream([new FakeTrack('video')]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }
  })
  vi.stubGlobal('window', {
    hubbub: {
      calls: { mediaAccess: async () => true, setActive, chooseScreen: async () => undefined },
      app: { openExternal: async () => undefined }
    }
  })
  useApp.setState((s) => {
    s.accounts.acc = {
      info: { id: 'acc', serverUrl: 'https://cloud.example', label: 'Test' },
      status: 'online',
      user: { id: 'alice', displayname: 'Alice' },
      caps: { features: [], config: {} },
      rooms: { room1: { token: 'room1', permissions: 0 } },
      roomsLoaded: true,
      tags: [],
      activeToken: 'room1',
      view: 'room'
    } as never
  })
})

const microphone = (i = 0): FakeStream => h.microphones[i] as FakeStream

describe('hanging up while the call is still joining', () => {
  it('joins nothing when the signaling settings arrive after the hang-up', async () => {
    const settings = deferred<unknown>()
    h.api.signalingSettings = vi.fn(() => settings.promise)
    const starting = startCall('acc', 'room1')
    await tick()
    expect(useCall.getState().active?.status).toBe('connecting')
    await leaveCall()
    expect(useCall.getState().active).toBeNull()
    settings.resolve({
      signalingMode: 'external',
      server: 'https://hpb.example',
      stunservers: [],
      turnservers: []
    })
    await starting
    expect(h.signalings).toHaveLength(0)
    expect(h.api.joinSession).not.toHaveBeenCalled()
    expect(h.api.joinCall).not.toHaveBeenCalled()
    expect(setActive).not.toHaveBeenCalledWith(true)
    expect(microphone().getTracks()[0].readyState).toBe('ended')
  })

  it('stops a microphone that opens after the hang-up', async () => {
    const opening = deferred<unknown>()
    h.openMicrophone = () => opening.promise
    const starting = startCall('acc', 'room1')
    await tick()
    await leaveCall()
    const stream = new FakeStream([new FakeTrack('audio')])
    opening.resolve(stream)
    await starting
    expect(stream.getTracks()[0].readyState).toBe('ended')
    expect(h.api.signalingSettings).not.toHaveBeenCalled()
  })

  it('closes a signaling connection that comes up after the hang-up', async () => {
    const connecting = deferred()
    h.connect = () => connecting.promise
    const starting = startCall('acc', 'room1')
    await tick()
    await leaveCall()
    connecting.resolve()
    await starting
    expect(h.signalings[0].closed).toBe(true)
    expect(h.api.joinSession).not.toHaveBeenCalled()
  })

  it('leaves the conversation session it got after the hang-up', async () => {
    const joining = deferred<unknown>()
    h.api.joinSession = vi.fn(() => joining.promise)
    const starting = startCall('acc', 'room1')
    await tick()
    await leaveCall()
    expect(h.api.leaveSession).not.toHaveBeenCalled()
    joining.resolve({ ok: true, status: 200, data: { sessionId: 'nc-session' } })
    await starting
    expect(h.api.leaveSession).toHaveBeenCalledTimes(1)
    expect(h.api.joinCall).not.toHaveBeenCalled()
  })

  it('leaves the call on the server when joining it finished after the hang-up', async () => {
    const joining = deferred()
    h.api.joinCall = vi.fn(() => joining.promise)
    const starting = startCall('acc', 'room1')
    await tick()
    expect(h.api.joinCall).toHaveBeenCalled()
    await leaveCall()
    expect(h.api.leaveCall).not.toHaveBeenCalled()
    joining.resolve()
    await starting
    expect(h.api.leaveCall).toHaveBeenCalledTimes(1)
    // No media was published, and the computer isn't kept awake for a call nobody sees
    expect(h.links).toHaveLength(0)
    expect(setActive).not.toHaveBeenCalledWith(true)
    expect(useCall.getState().active).toBeNull()
  })

  it('joins, publishes and leaves as before when nobody hangs up early', async () => {
    await startCall('acc', 'room1')
    expect(useCall.getState().active?.status).toBe('connected')
    expect(setActive).toHaveBeenLastCalledWith(true)
    expect(h.links).toHaveLength(1)
    expect(h.links[0].offers).toBe(1)
    await leaveCall()
    expect(h.api.leaveCall).toHaveBeenCalledTimes(1)
    expect(h.api.leaveSession).toHaveBeenCalledTimes(1)
    expect(h.signalings[0].closed).toBe(true)
    expect(h.links[0].closed).toBe(true)
    expect(setActive).toHaveBeenLastCalledWith(false)
    expect(microphone().getTracks()[0].readyState).toBe('ended')
  })
})

/** The offers for our own media that really went out to the signaling server */
const offersSent = (): number =>
  h.signalings[0].sent.filter((m) => m.to === 'me' && m.data.type === 'offer' && m.data.roomType === 'video')
    .length

/** The media connection breaks, as it does when the network goes */
function fail(link: (typeof h.links)[number]): void {
  link.pc.connectionState = 'failed'
  link.pc.onconnectionstatechange?.()
}

describe('our media after the connection was lost', () => {
  it('is published again once the signaling connection is back, not into the void', async () => {
    await startCall('acc', 'room1')
    const signaling = h.signalings[0]
    expect(offersSent()).toBe(1)
    // The network goes: signaling is reconnecting when the media connection gives up
    signaling.connected = false
    signaling.on.connection('reconnecting')
    fail(h.links[0])
    await tick()
    expect(h.links[0].closed).toBe(true)
    expect(h.links).toHaveLength(1)
    // Back, with the session resumed (no reset)
    signaling.connected = true
    signaling.on.connection('connected')
    await tick()
    expect(useCall.getState().active?.status).toBe('connected')
    expect(h.links).toHaveLength(2)
    expect(offersSent()).toBe(2)
  })

  it('is published once when the reconnect starts a new session', async () => {
    await startCall('acc', 'room1')
    const signaling = h.signalings[0]
    signaling.connected = false
    signaling.on.connection('reconnecting')
    fail(h.links[0])
    await tick()
    signaling.connected = true
    signaling.on.connection('connected')
    signaling.on.reset()
    await tick()
    expect(h.links).toHaveLength(2)
    expect(offersSent()).toBe(2)
  })

  it('is offered again when the media server never answered the offer', async () => {
    vi.useFakeTimers()
    try {
      await startCall('acc', 'room1')
      expect(offersSent()).toBe(1)
      await vi.advanceTimersByTimeAsync(15_000)
      expect(offersSent()).toBe(2)
      expect(h.links[0].closed).toBe(true)
      // Answered this time: nothing more is offered
      const offer = h.signalings[0].sent.findLast((m) => m.data.type === 'offer')!
      h.signalings[0].on.message('me', { type: 'answer', sid: offer.data.sid, payload: { sdp: 'v=0' } })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(offersSent()).toBe(2)
      expect(h.links[1].closed).toBe(false)
    } finally {
      await leaveCall()
      vi.useRealTimers()
    }
  })
})

/** What the signaling server passed on to someone else in the call */
const told = (to: string, type: string, name: string): number =>
  h.signalings[0].sent.filter(
    (m) =>
      m.to === to && m.data.type === type && (m.data.payload as { name?: string } | undefined)?.name === name
  ).length

/** The device is unplugged: its track ends by itself */
function unplug(track: FakeTrack): void {
  track.readyState = 'ended'
  track.onended?.()
}

describe('a microphone or camera that is unplugged during the call', () => {
  beforeEach(async () => {
    await startCall('acc', 'room1')
    h.signalings[0].on.participants({ users: [{ sessionId: 'bob', inCall: 7 }] })
  })

  it('goes on with another microphone', async () => {
    const first = microphone().getTracks()[0]
    unplug(first)
    await tick()
    expect(h.microphones).toHaveLength(2)
    const next = microphone(1).getTracks()[0]
    expect(h.links[0].pc.replaced).toEqual([next])
    expect(next.readyState).toBe('live')
    expect(useCall.getState().active?.listenOnly).toBe(false)
    // The new one is watched too
    expect(next.onended).toBeTypeOf('function')
  })

  it('says there is no microphone when no other one opens', async () => {
    h.openMicrophone = async () => {
      throw new Error('NotFoundError')
    }
    const before = told('bob', 'mute', 'audio')
    unplug(microphone().getTracks()[0])
    await tick()
    expect(useCall.getState().active?.listenOnly).toBe(true)
    expect(h.links[0].pc.replaced).toEqual([null])
    expect(told('bob', 'mute', 'audio')).toBe(before + 1)
  })

  it('keeps the microphone muted when the call was muted', async () => {
    useCall.setState((s) => void (s.active!.muted = true))
    unplug(microphone().getTracks()[0])
    await tick()
    expect(microphone(1).getTracks()[0].enabled).toBe(false)
  })

  it('goes on with another camera', async () => {
    await setVideo(true)
    const first = h.cameras[0] as FakeTrack
    unplug(first)
    await tick()
    expect(h.cameras).toHaveLength(2)
    expect(h.links[0].pc.replaced).toEqual([first, h.cameras[1]])
    expect(useCall.getState().active?.videoOn).toBe(true)
  })

  it('turns the camera off for everyone when no other one opens', async () => {
    await setVideo(true)
    expect(told('bob', 'unmute', 'video')).toBe(1)
    h.openCamera = async () => {
      throw new Error('NotFoundError')
    }
    const before = told('bob', 'mute', 'video')
    unplug(h.cameras[0] as FakeTrack)
    await tick()
    expect(useCall.getState().active?.videoOn).toBe(false)
    expect(h.links[0].pc.replaced).toEqual([h.cameras[0], null])
    expect(told('bob', 'mute', 'video')).toBe(before + 1)
  })

  it('notices on a change of devices too, when the track ended without saying so', async () => {
    const listeners: (() => void)[] = []
    await leaveCall()
    h.microphones.length = h.signalings.length = h.links.length = 0
    ;(navigator.mediaDevices as unknown as { addEventListener: unknown }).addEventListener = (
      _type: string,
      fn: () => void
    ) => void listeners.push(fn)
    await startCall('acc', 'room1')
    expect(listeners).toHaveLength(1)
    microphone().getTracks()[0].readyState = 'ended'
    listeners[0]()
    await tick()
    expect(h.microphones).toHaveLength(2)
    expect(h.links[0].pc.replaced).toEqual([microphone(1).getTracks()[0]])
  })
})

describe('a screen share whose connection fails', () => {
  const unshared = (): number => h.signalings[0].sent.filter((m) => m.data.type === 'unshareScreen').length

  it('stops sharing, and says so, instead of only looking shared', async () => {
    await startCall('acc', 'room1')
    await shareScreen('screen:1')
    const link = h.links[1]
    expect(link.roomType).toBe('screen')
    expect(useCall.getState().active?.sharing).toBe(true)
    link.pc.connectionState = 'connected'
    link.pc.onconnectionstatechange?.()
    fail(link)
    expect(useCall.getState().active?.sharing).toBe(false)
    expect(link.closed).toBe(true)
    expect(unshared()).toBeGreaterThan(0)
    expect(useApp.getState().toast?.text).toMatch(/no longer shared/)
  })

  it('stops sharing when the share never connects', async () => {
    vi.useFakeTimers()
    try {
      await startCall('acc', 'room1')
      await shareScreen('screen:1')
      await vi.advanceTimersByTimeAsync(19_999)
      expect(useCall.getState().active?.sharing).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(useCall.getState().active?.sharing).toBe(false)
    } finally {
      await leaveCall()
      vi.useRealTimers()
    }
  })

  it('goes on sharing once it connected', async () => {
    vi.useFakeTimers()
    try {
      await startCall('acc', 'room1')
      await shareScreen('screen:1')
      h.links[1].pc.connectionState = 'connected'
      h.links[1].pc.onconnectionstatechange?.()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(useCall.getState().active?.sharing).toBe(true)
    } finally {
      await leaveCall()
      vi.useRealTimers()
    }
  })
})

describe('turning the camera on with a double click', () => {
  it('opens the camera once', async () => {
    await startCall('acc', 'room1')
    const opening = deferred<unknown>()
    h.openCamera = () => opening.promise
    const first = setVideo(true)
    const second = setVideo(true)
    await tick()
    const track = new FakeTrack('video')
    opening.resolve(track)
    await Promise.all([first, second])
    expect(h.cameras).toEqual([track])
    expect(useCall.getState().active?.videoOn).toBe(true)
    // Off again stops the one camera there is, so its light goes out
    await setVideo(false)
    expect(track.readyState).toBe('ended')
  })

  it('ends up off when off is asked while the camera is still starting', async () => {
    await startCall('acc', 'room1')
    const opening = deferred<unknown>()
    h.openCamera = () => opening.promise
    const on = setVideo(true)
    const off = setVideo(false)
    const track = new FakeTrack('video')
    opening.resolve(track)
    await Promise.all([on, off])
    expect(useCall.getState().active?.videoOn).toBe(false)
    expect(track.readyState).toBe('ended')
  })
})

describe('a call message that fails to apply', () => {
  it('is logged instead of becoming an unhandled rejection', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await startCall('acc', 'room1')
    h.badAnswer = true
    const offer = h.signalings[0].sent.findLast((m) => m.data.type === 'offer')!
    h.signalings[0].on.message('me', { type: 'answer', sid: offer.data.sid, payload: { sdp: 'garbage' } })
    await tick()
    h.badAnswer = false
    expect(warn).toHaveBeenCalledWith('Call message “answer” failed', expect.any(Error))
    warn.mockRestore()
  })
})
