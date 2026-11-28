import { describe, expect, it } from 'vitest'
import { encodeWav, recordingName } from './wav'

describe('encodeWav', () => {
  it('writes a mono 16-bit PCM header and clamps the samples', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 16000)
    const v = new DataView(wav)
    const text = (at: number): string => String.fromCharCode(...new Uint8Array(wav, at, 4))
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
    expect(v.getUint16(22, true)).toBe(1)
    expect(v.getUint32(24, true)).toBe(16000)
    expect(v.getUint32(40, true)).toBe(8)
    expect([1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([32767, -32768, 32767])
  })
})

describe('recordingName', () => {
  it('names it like Talk on the web, without characters files can’t have', () => {
    expect(recordingName('Team: A/B', new Date(2026, 10, 28, 9, 5, 3))).toBe(
      'Talk recording from 2026-11-28 09-05-03 (Team A B).wav'
    )
  })
})
