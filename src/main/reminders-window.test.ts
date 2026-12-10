import { describe, expect, it, vi } from 'vitest'
import { remindersWindowOptions } from './reminders-window'

vi.mock('electron', () => ({
  app: {},
  screen: {},
  desktopCapturer: {},
  powerSaveBlocker: {},
  shell: {},
  systemPreferences: {}
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

describe('remindersWindowOptions', () => {
  it('is a small window on top, without a frame, that does not take the focus when it opens', () => {
    expect(remindersWindowOptions()).toMatchObject({
      frame: false,
      alwaysOnTop: true,
      show: false,
      skipTaskbar: true,
      resizable: false,
      title: 'notify.remindersWindow'
    })
  })
})
