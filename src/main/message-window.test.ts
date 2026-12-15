import { describe, expect, it, vi } from 'vitest'
import { isMessageWindow, messageWindowOptions } from './message-window'

vi.mock('electron', () => ({
  app: {},
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 25, width: 1440, height: 875 } }) },
  BrowserWindow: { getAllWindows: () => [] },
  desktopCapturer: {},
  powerSaveBlocker: {},
  shell: {},
  systemPreferences: {}
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))
vi.mock('./storage', () => ({ readJson: () => null, writeJson: () => undefined }))

describe('windows to read a message in', () => {
  it('are told by their frame names, apart from the composer’s', () => {
    expect(isMessageWindow('hubbub-message-1b2c')).toBe(true)
    expect(isMessageWindow('hubbub-message-')).toBe(false)
    expect(isMessageWindow('hubbub-compose-1b2c')).toBe(false)
  })
  it('open larger than a message being written the first time, placed by the system', () => {
    expect(messageWindowOptions()).toMatchObject({ width: 860, height: 760, title: 'dialogs.messageWindow' })
  })
})
