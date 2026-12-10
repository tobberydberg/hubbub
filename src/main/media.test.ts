import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ protocol: { handle: vi.fn() } }))
vi.mock('./accounts', () => ({ getAccount: vi.fn(), getCredentials: vi.fn() }))
vi.mock('./http', () => ({ accountSession: vi.fn(), authHeaders: vi.fn() }))

const { generatedAvatar } = await import('./media')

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
