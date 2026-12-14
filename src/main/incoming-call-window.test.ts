import { describe, expect, it, vi } from 'vitest'
import { incomingCallWindowOptions } from './incoming-call-window'

vi.mock('electron', () => ({
  app: {},
  screen: {},
  desktopCapturer: {},
  powerSaveBlocker: {},
  shell: {},
  systemPreferences: {}
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

describe('incomingCallWindowOptions', () => {
  it('is a small window on top, without a frame, that does not take the focus when it opens', () => {
    expect(incomingCallWindowOptions()).toMatchObject({
      frame: false,
      alwaysOnTop: true,
      show: false,
      skipTaskbar: true,
      resizable: false,
      width: 360,
      title: 'callsUx.incomingWindow'
    })
  })
})
