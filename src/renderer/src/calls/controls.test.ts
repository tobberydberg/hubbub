import { describe, expect, it } from 'vitest'
import { callControlsAt } from './controls'

describe('callControlsAt', () => {
  it('puts them where chosen with the left bar', () => {
    expect(callControlsAt('sidebar', 'bar')).toBe('sidebar')
    expect(callControlsAt('rail', 'bar')).toBe('rail')
    expect(callControlsAt('off', 'bar')).toBe('off')
  })
  it('puts the left bar’s in the sidebar with the dock style, which has no left bar', () => {
    expect(callControlsAt('rail', 'dock')).toBe('sidebar')
    expect(callControlsAt('sidebar', 'dock')).toBe('sidebar')
    expect(callControlsAt('off', 'dock')).toBe('off')
  })
})
