import { describe, expect, it, vi } from 'vitest'
import { keepOnScreen, miniWindowOptions } from './calls'

vi.mock('electron', () => ({
  app: {},
  screen: {},
  desktopCapturer: {},
  powerSaveBlocker: {},
  shell: {},
  systemPreferences: {}
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

const area = { x: 0, y: 25, width: 1440, height: 875 }

describe('keepOnScreen', () => {
  it('keeps a place on the screen', () => {
    expect(keepOnScreen({ x: 100, y: 200, width: 320, height: 228 }, area)).toEqual({ x: 100, y: 200 })
  })
  it('allows a window half over the edge', () => {
    expect(keepOnScreen({ x: 1250, y: 700, width: 320, height: 228 }, area)).toEqual({ x: 1250, y: 700 })
  })
  it('moves a window left on a screen that is gone into the corner', () => {
    expect(keepOnScreen({ x: 2500, y: 300, width: 320, height: 228 }, area)).toEqual({ x: 1096, y: 648 })
    expect(keepOnScreen({ x: 100, y: -400, width: 320, height: 228 }, area)).toEqual({ x: 1096, y: 648 })
  })
  it('or into the top corner, for a window that starts there', () => {
    expect(keepOnScreen({ x: 2500, y: 300, width: 360, height: 146 }, area, 'top')).toEqual({
      x: 1056,
      y: 49
    })
  })
})

describe('miniWindowOptions', () => {
  it('is a small window on top, without a frame, that does not take the focus when it opens', () => {
    const o = miniWindowOptions()
    expect(o).toMatchObject({
      frame: false,
      alwaysOnTop: true,
      show: false,
      skipTaskbar: true,
      resizable: false
    })
  })
})
