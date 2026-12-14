import { describe, expect, it, vi } from 'vitest'
import { composeWindowBounds, isComposeWindow } from './compose-window'

vi.mock('electron', () => ({
  app: {},
  screen: {},
  BrowserWindow: { getAllWindows: () => [] },
  desktopCapturer: {},
  powerSaveBlocker: {},
  shell: {},
  systemPreferences: {}
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))
vi.mock('./storage', () => ({ readJson: () => null, writeJson: () => undefined }))

const AREA = { x: 0, y: 25, width: 1440, height: 875 }

describe('message windows', () => {
  it('are told by their frame names', () => {
    expect(isComposeWindow('hubbub-compose-1b2c')).toBe(true)
    expect(isComposeWindow('hubbub-compose-')).toBe(false)
    expect(isComposeWindow('hubbub-call')).toBe(false)
  })
  it('open at a size of their own the first time, placed by the system', () => {
    expect(composeWindowBounds(null, 0, AREA)).toEqual({ width: 760, height: 700 })
  })
  it('open where the last one was left, a step further for each one open', () => {
    const saved = { x: 200, y: 100, width: 800, height: 600 }
    expect(composeWindowBounds(saved, 0, AREA)).toEqual(saved)
    expect(composeWindowBounds(saved, 2, AREA)).toEqual({ x: 256, y: 156, width: 800, height: 600 })
  })
  it('stay on the screen, and no smaller than they can be or larger than it', () => {
    expect(composeWindowBounds({ x: 5000, y: 100, width: 200, height: 3000 }, 0, AREA)).toEqual({
      x: 1440 - 480 - 24,
      y: 25,
      width: 480,
      height: 875
    })
  })
})
