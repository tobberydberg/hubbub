import { describe, expect, it } from 'vitest'
import { boxSpeaker, settlesIn, speakerBoxShown, SPEAKER_SETTLE_MS } from './people-placement'

const tile = (id: string, speaking = false, lastSpokeAt = 0, self = false) => ({
  id,
  speaking,
  lastSpokeAt,
  self
})

describe('boxSpeaker', () => {
  it('starts with whoever talks, else who talked last, never you', () => {
    const now = 10_000
    expect(boxSpeaker([tile('me', true, 9000, true), tile('a'), tile('b', true, 9500)], null, now)?.id).toBe(
      'b'
    )
    expect(
      boxSpeaker([tile('me', true, 9000, true), tile('a', false, 2000), tile('b', false, 5000)], null, now)
        ?.id
    ).toBe('b')
    expect(boxSpeaker([tile('me', false, 0, true), tile('a'), tile('b')], null, now)?.id).toBe('a')
    expect(boxSpeaker([tile('me', true, 1, true)], null, now)).toBeNull()
  })

  it('keeps the one shown while someone else has only just started talking', () => {
    const tiles = [tile('a', false, 1000), tile('b', true, 9000)]
    expect(boxSpeaker(tiles, 'a', 9000 + SPEAKER_SETTLE_MS - 1)?.id).toBe('a')
    expect(boxSpeaker(tiles, 'a', 9000 + SPEAKER_SETTLE_MS)?.id).toBe('b')
  })

  it('stays when the other one stopped before it settled', () => {
    expect(boxSpeaker([tile('a', false, 1000), tile('b', false, 9000)], 'a', 20_000)?.id).toBe('a')
  })

  it('picks again when the one shown left the call', () => {
    expect(boxSpeaker([tile('b', false, 9000)], 'a', 20_000)?.id).toBe('b')
  })
})

describe('settlesIn', () => {
  it('says when someone talking now may be shown', () => {
    const tiles = [tile('a', false, 1000), tile('b', true, 9000)]
    expect(settlesIn(tiles, 'a', 9500)).toBe(SPEAKER_SETTLE_MS - 500)
    expect(settlesIn(tiles, 'a', 9000 + SPEAKER_SETTLE_MS)).toBeNull()
    expect(settlesIn(tiles, 'b', 9500)).toBeNull()
    expect(settlesIn([tile('a'), tile('b')], 'a', 9500)).toBeNull()
  })
})

describe('speakerBoxShown', () => {
  it('shows over a shared screen or a whiteboard, not over the speaker', () => {
    expect(speakerBoxShown('speaker', true, false)).toBe(true)
    expect(speakerBoxShown('speaker', true, true)).toBe(false)
    expect(speakerBoxShown('speaker', false, false)).toBe(false)
    expect(speakerBoxShown('below', true, false)).toBe(false)
  })
})
