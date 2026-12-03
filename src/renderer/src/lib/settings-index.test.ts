import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SETTINGS_PAGES, resolveSettingsTarget, type SettingsTarget } from './settings-index'

/**
 * Every setting Settings had before it was regrouped (by its preference key, or "where:what" for what's
 * kept elsewhere). Each must still be reachable: in the source of Settings as it is now. Never take a key
 * off this list; add new ones.
 */
const REACHABLE_BEFORE = [
  // Display
  'theme',
  'collapsedThreads',
  'linkPreviews',
  'chatLayout',
  'chatBubbles',
  'bubbleTheme',
  'railLarge',
  'railLabels',
  'railSimple',
  'railShortcuts',
  'railOrder',
  // Features
  'features',
  'searchParts',
  // Notifications
  'notificationsEnabled',
  'notifySound',
  'focusBusy',
  'focusCalls',
  'focusDnd',
  'focusQuiet',
  'focusQuietFrom',
  'focusQuietTo',
  'focusMentions',
  'focusSummary',
  // Sidebar
  'showArchived',
  'switcherSearch',
  // Calls
  'ringForCalls',
  'callSetup',
  'callStartView',
  'microphoneId',
  'cameraId',
  'speakerId',
  'backgroundBlur',
  'noiseSuppression',
  'pushToTalk',
  'shareRecordings',
  // Calendar
  'calendarAccess',
  'defaultCalendars',
  'mailInvitations',
  'mailInvitationMailboxes',
  'calendarWeekNumbers',
  'calendarTasks',
  'calendarWeekends',
  'meetingStrip',
  'meetingNotesAuto',
  'meetingNotesEditable',
  'eventReminders',
  'invitationBadge',
  'sources:calendars',
  // Mail
  'mailInvitationSource',
  'imap:settings',
  'imap:folders',
  'mailIdentities',
  'contactSuggestions',
  'mailRulesVia',
  'sieveServers',
  'mailMarkRead',
  'mailConversations',
  'mailNotify',
  'mailPlainText',
  'mailLinkLimitMb',
  'mailLinkDays',
  'mailLinkPassword',
  'mailUndoSend',
  'mailReceiptDefault',
  'mailReceipts',
  'mailInviteTrash',
  'mailTrustedImages',
  'mailTemplates',
  'mailOfflineKeep',
  'mailSecurityAuto',
  'mailKeepPassphrase',
  'mailSecurityDefaults',
  'mailKeyLookup',
  'mailKeyServers',
  'mailSmimeWhere',
  'keys:store',
  'mailto:handler',
  // Microsoft 365
  'microsoft:accounts',
  // AI
  'aiOptions',
  // Desktop
  'desktop:openAtLogin',
  'desktop:runInBackground',
  'desktop:spellcheck',
  // Advanced
  'sendOnCtrlEnter',
  'convertEmoticons',
  'certs:trusted'
]

/** What shows that a setting kept outside the preferences is changed in Settings' source */
const NEEDLE: Record<string, string> = {
  'sources:calendars': "type: 'calendar-source'",
  'imap:settings': 'window.hubbub.imap.set(',
  'imap:folders': '<FolderChecklist',
  'keys:store': 'window.hubbub.mailKeys.import(',
  'mailto:handler': 'window.hubbub.mailtoHandler.set(',
  'microsoft:accounts': 'window.hubbub.microsoft.signIn(',
  'desktop:openAtLogin': 'change({ openAtLogin',
  'desktop:runInBackground': 'change({ runInBackground',
  'desktop:spellcheck': 'change({ spellcheck',
  'certs:trusted': 'window.hubbub.certificates.remove(',
  'server:accounts': "type: 'server-settings'"
}

const here = dirname(fileURLToPath(import.meta.url))

/** The source of Settings: SettingsModal and every file it imports by a relative path, and theirs */
function settingsSource(): string {
  const seen = new Set<string>()
  const queue = [resolve(here, '../components/modals/SettingsModal.tsx')]
  const texts: string[] = []
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    texts.push(text)
    for (const m of text.matchAll(/from '(\.\.?\/[^']+)'/g)) {
      const base = resolve(dirname(file), m[1])
      const found = [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`].find((f) => existsSync(f))
      if (found) queue.push(found)
    }
  }
  return texts.join('\n')
}

describe('Settings pages', () => {
  it('has unique pages and sections', () => {
    const pages = SETTINGS_PAGES.map((p) => p.id)
    expect(new Set(pages).size).toBe(pages.length)
    for (const p of SETTINGS_PAGES) {
      const ids = p.sections.map((s) => s.id)
      expect(new Set(ids).size, p.id).toBe(ids.length)
    }
  })

  it('opens the old tabs where their settings went', () => {
    const cases: [
      SettingsTarget | undefined,
      string | undefined,
      ReturnType<typeof resolveSettingsTarget>
    ][] = [
      [undefined, undefined, { page: 'accounts' }],
      ['display', undefined, { page: 'appearance' }],
      ['sidebar', undefined, { page: 'appearance', section: 'conversation-list' }],
      ['calls', undefined, { page: 'chat', section: 'calls' }],
      ['microsoft', undefined, { page: 'accounts', section: 'microsoft' }],
      ['mail', undefined, { page: 'mail' }],
      ['notifications', 'focus', { page: 'notifications', section: 'focus' }],
      ['ai', undefined, { page: 'ai' }],
      ['features', undefined, { page: 'features' }],
      ['desktop', undefined, { page: 'desktop' }],
      ['advanced', undefined, { page: 'advanced' }],
      ['about', undefined, { page: 'about' }],
      ['calendar', undefined, { page: 'calendar' }]
    ]
    for (const [tab, section, want] of cases)
      expect(resolveSettingsTarget(tab, section), String(tab)).toEqual(want)
    // Something unknown opens the first page rather than nothing
    expect(resolveSettingsTarget('nonsense')).toEqual({ page: 'accounts' })
  })
})

describe('Every setting that was in Settings still is', () => {
  const source = settingsSource()

  it.each(REACHABLE_BEFORE)('%s is in Settings', (key) => {
    const needle = NEEDLE[key]
    if (needle) expect(source.includes(needle), needle).toBe(true)
    else expect(new RegExp(`\\b${key}\\b`).test(source), key).toBe(true)
  })

  it('opens every section it can jump to', () => {
    // Pages wrap their parts in <Section page=… id=…>; each section of each page is used
    for (const p of SETTINGS_PAGES)
      for (const s of p.sections)
        expect(source.includes(`page="${p.id}"`) && source.includes(`id="${s.id}"`), `${p.id}#${s.id}`).toBe(
          true
        )
  })
})
