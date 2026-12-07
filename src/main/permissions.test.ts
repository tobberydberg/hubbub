import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, session: {} }))
const { allowsPermission, isOwnPage, OWN_PERMISSIONS } = await import('./permissions')

describe('allowsPermission', () => {
  const own = { ownWindow: true, mainFrame: true }
  it('gives Hubbub’s own windows what calls, copying and full screen need', () => {
    for (const permission of [
      'media',
      'display-capture',
      'speaker-selection',
      'clipboard-sanitized-write',
      'fullscreen'
    ])
      expect(allowsPermission({ permission, ...own }), permission).toBe(true)
  })
  it('refuses everything else', () => {
    for (const permission of [
      'geolocation',
      'notifications',
      'midi',
      'midiSysex',
      'pointerLock',
      'keyboardLock',
      'openExternal',
      'clipboard-read',
      'window-management',
      'idle-detection',
      'storage-access',
      'top-level-storage-access',
      'fileSystem',
      'hid',
      'serial',
      'usb',
      'mediaKeySystem',
      'unknown',
      'something-new'
    ])
      expect(allowsPermission({ permission, ...own }), permission).toBe(false)
  })
  it('refuses anything but Hubbub’s own windows, and frames inside them', () => {
    for (const permission of OWN_PERMISSIONS) {
      expect(allowsPermission({ permission, ownWindow: false, mainFrame: true })).toBe(false)
      expect(allowsPermission({ permission, ownWindow: true, mainFrame: false })).toBe(false)
    }
  })
})

describe('isOwnPage', () => {
  it('knows the app’s own page, and the development server’s', () => {
    expect(isOwnPage('app://hubbub/index.html', undefined)).toBe(true)
    expect(isOwnPage('app://hubbub/', 'http://localhost:5173')).toBe(true)
    expect(isOwnPage('http://localhost:5173/', 'http://localhost:5173')).toBe(true)
  })
  it('takes nothing else for it', () => {
    expect(isOwnPage('http://localhost:5173/', undefined)).toBe(false)
    expect(isOwnPage('https://cloud.example.com/', 'http://localhost:5173')).toBe(false)
    expect(isOwnPage('http://localhost:5174/', 'http://localhost:5173')).toBe(false)
    expect(isOwnPage(undefined, 'http://localhost:5173')).toBe(false)
    expect(isOwnPage('about:blank', undefined)).toBe(false)
    expect(isOwnPage('not a url', 'http://localhost:5173')).toBe(false)
    expect(isOwnPage('app://other/index.html', undefined)).toBe(false)
    expect(isOwnPage('hubbub-media://acc/avatar/user/x', undefined)).toBe(false)
  })
  it('no longer takes any file for it, only the window’s own when it had to be loaded the old way', () => {
    const page = 'file:///Applications/Hubbub.app/Contents/Resources/app.asar/out/renderer/index.html'
    expect(isOwnPage(page, undefined)).toBe(false)
    expect(isOwnPage('file:///Users/someone/Downloads/evil.html', undefined)).toBe(false)
    expect(isOwnPage(page, undefined, page)).toBe(true)
    expect(isOwnPage(`${page}#/x`, undefined, page)).toBe(true)
    expect(isOwnPage('file:///Users/someone/Downloads/evil.html', undefined, page)).toBe(false)
  })
})
