import { describe, expect, it } from 'vitest'
import { NOTIFY_DEFAULTS, SERVER_LABEL, serverKindOf } from './notify-kinds'

describe('notification kinds', () => {
  it('sorts Nextcloud’s notifications by the app they come from', () => {
    expect(serverKindOf('deck')).toBe('deck')
    expect(serverKindOf('files_sharing')).toBe('shares')
    expect(serverKindOf('federatedfilesharing')).toBe('shares')
    expect(serverKindOf('comments')).toBe('mentions')
    expect(serverKindOf('text')).toBe('mentions')
    expect(serverKindOf('updatenotification')).toBe('nextcloud')
  })

  it('leaves Talk’s and the calendar’s to the conversations and the Reminders window', () => {
    expect(serverKindOf('spreed')).toBeNull()
    expect(serverKindOf('dav')).toBeNull()
  })

  it('labels each of them', () => {
    expect(SERVER_LABEL).toEqual({
      deck: 'deck',
      shares: 'share',
      mentions: 'mention',
      nextcloud: 'nextcloud'
    })
  })

  it('keeps what Hubbub told you before on, and what it never did off, at first', () => {
    expect(NOTIFY_DEFAULTS).toMatchObject({
      notifyChat: true,
      notifyMessageReminders: true,
      notifyRecordings: true,
      notifyDeck: false,
      notifyShares: false,
      notifyMentions: false,
      notifyNextcloud: false
    })
  })
})
