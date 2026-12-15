import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ protocol: { handle: vi.fn() } }))
vi.mock('./accounts', () => ({ getAccount: vi.fn(), getCredentials: vi.fn() }))
vi.mock('./http', () => ({ accountSession: vi.fn(), authHeaders: vi.fn() }))

const { generatedAvatar, playerRange, streamPath, streamable } = await import('./media')

describe('generatedAvatar', () => {
  const headers = (value?: string) => new Headers(value === undefined ? {} : { 'X-NC-IsCustomAvatar': value })

  it('is a picture the server drew, by its own word', () => {
    expect(generatedAvatar(headers('0'))).toBe(true)
    expect(generatedAvatar(headers('1'))).toBe(false)
  })

  it('takes a picture from a server that doesn’t say as uploaded', () => {
    expect(generatedAvatar(headers())).toBe(false)
  })
})

describe('streaming the user’s videos and sounds to the viewer', () => {
  it('reads only paths in the user’s own files', () => {
    expect(streamPath(['Movies', 'Clip one.mp4'], 'alice')).toBe(
      '/remote.php/dav/files/alice/Movies/Clip%20one.mp4'
    )
    expect(streamPath(['..', 'bob', 'x.mp4'], 'alice')).toBeNull()
    expect(streamPath(['a', '.', 'x.mp4'], 'alice')).toBeNull()
    expect(streamPath(['a\\..', 'x.mp4'], 'alice')).toBeNull()
    expect(streamPath(['a\0b'], 'alice')).toBeNull()
    expect(streamPath([], 'alice')).toBeNull()
  })

  it('passes on one plain range of bytes, nothing else', () => {
    expect(playerRange('bytes=0-')).toBe('bytes=0-')
    expect(playerRange(' bytes=100-200 ')).toBe('bytes=100-200')
    expect(playerRange('bytes=0-1,5-6')).toBeNull()
    expect(playerRange('items=0-1')).toBeNull()
    expect(playerRange(null)).toBeNull()
  })

  it('streams videos and sounds only', () => {
    expect(streamable('video/mp4')).toBe(true)
    expect(streamable('audio/mpeg')).toBe(true)
    expect(streamable('text/html')).toBe(false)
    expect(streamable('image/svg+xml')).toBe(false)
    expect(streamable('')).toBe(false)
  })
})
