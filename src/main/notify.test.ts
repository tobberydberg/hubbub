import { describe, expect, it, vi } from 'vitest'
import { withKind } from './notify'

vi.mock('electron', () => ({ app: {}, Notification: {}, shell: {} }))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

describe('withKind', () => {
  it('puts what it is in the subtitle on macOS', () => {
    expect(withKind({ title: 'Sprint review', kind: 'Event reminder' }, 'darwin')).toEqual({
      title: 'Sprint review',
      subtitle: 'Event reminder'
    })
  })
  it('puts it before the title elsewhere', () => {
    expect(withKind({ title: 'Anna Berg', kind: 'New mail' }, 'win32')).toEqual({
      title: 'New mail · Anna Berg'
    })
    expect(withKind({ title: 'Anna Berg', kind: 'New mail' }, 'linux')).toEqual({
      title: 'New mail · Anna Berg'
    })
  })
  it('leaves a notification without a kind as it is', () => {
    expect(withKind({ title: 'Hubbub' }, 'darwin')).toEqual({ title: 'Hubbub' })
  })
})
