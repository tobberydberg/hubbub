import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPreferredSystemLanguages: () => ['sv-SE', 'en-US'] } }))
vi.mock('./storage', () => ({ readJson: () => ({}) }))

const { mainLanguage, mt, onLanguageChange, setMainLanguage } = await import('./i18n')

describe('main process strings', () => {
  it('starts in the system language, and changes when told', () => {
    expect(mainLanguage()).toBe('sv')
    expect(mt('menu.file')).toBe('Arkiv')
    const changed = vi.fn()
    const stop = onLanguageChange(changed)
    setMainLanguage('en')
    expect(changed).toHaveBeenCalledTimes(1)
    setMainLanguage('en')
    expect(changed).toHaveBeenCalledTimes(1)
    stop()
    expect(mt('menu.file')).toBe('File')
  })

  it('lets a listener listen again while being told (as the menu does) without telling it twice', () => {
    let calls = 0
    let stop = (): void => {}
    const listen = (): void => {
      stop = onLanguageChange(() => {
        calls++
        stop()
        listen()
      })
    }
    listen()
    setMainLanguage('sv')
    setMainLanguage('en')
    stop()
    expect(calls).toBe(2)
  })

  it('fills in variables', () => {
    setMainLanguage('en')
    expect(mt('menu.quit', { app: 'Hubbub' })).toBe('Quit Hubbub')
    expect(mt('tray.chatUnread', { count: 3 })).toBe('Chat · 3 unread')
    setMainLanguage('sv')
    expect(mt('updates.available', { version: '1.0.0' })).toBe('Hubbub 1.0.0 finns')
  })
})
