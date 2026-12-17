import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { i18next } from '@renderer/i18n'
import { resources } from '@renderer/i18n/resources'
import { FEATURES } from './features'
import {
  SETTINGS_INDEX,
  SETTINGS_PAGES,
  resolveSettingsTarget,
  searchSettings,
  type SettingsKey,
  type SettingsTarget
} from './settings-index'

/** A string of settings.json in a language */
const text = (lng: 'en' | 'sv', key: string): string => i18next.getFixedT(lng, 'settings')(key as SettingsKey)

/** The keys of a namespace's strings */
const keysOf = (strings: object, prefix = ''): string[] =>
  Object.entries(strings).flatMap(([k, v]) =>
    typeof v === 'string' ? [prefix + k] : keysOf(v as object, `${prefix}${k}.`)
  )

/**
 * Every setting Settings had before it was regrouped (by its preference key, or "where:what" for what's
 * kept elsewhere). Each must still be reachable: in the source of Settings as it is now, and found by its
 * search. Never take a key off this list; add new ones.
 */
const REACHABLE_BEFORE = [
  // Display
  'theme',
  'language',
  'collapsedThreads',
  'linkPreviews',
  'groupedPictures',
  'chatLayout',
  'chatBubbles',
  'bubbleTheme',
  'railLarge',
  'railLabels',
  'railSimple',
  'railShortcuts',
  'railOrder',
  'railStyle',
  'railMore',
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
  'eventTalk',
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
  'deck:calendar',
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
  'msRegistration',
  // AI
  'aiOptions',
  // Desktop
  'desktop:openAtLogin',
  'desktop:runInBackground',
  'desktop:spellcheck',
  // Opening files (added after the regrouping)
  'filesOpenOutside',
  // Mail's folders for all accounts (added after the regrouping)
  'mailUnified',
  // Mail's preview lines, labels in the list and their colours (added after the regrouping)
  'mailPreview',
  'mailLabelsInList',
  'mailLabelColors',
  // Which calendars start focus time (added after the regrouping)
  'focusCalendars',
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
  'server:accounts': "type: 'server-settings'",
  'deck:calendar': 'setDeckCalendar(',
  focusCalendars: 'setFocusCounts('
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
      ['microsoft', undefined, { page: 'microsoft' }],
      ['mail', undefined, { page: 'mail' }],
      ['notifications', 'focus', { page: 'notifications', section: 'focus' }],
      ['ai', undefined, { page: 'ai' }],
      ['features', undefined, { page: 'features' }],
      ['desktop', undefined, { page: 'desktop' }],
      ['advanced', undefined, { page: 'advanced' }],
      ['about', undefined, { page: 'about' }],
      ['calendar', undefined, { page: 'calendar' }],
      ['files', undefined, { page: 'files' }],
      // Sections that moved to the page of the part they're about
      ['accounts', 'mail-accounts', { page: 'mail', section: 'account' }],
      ['accounts', 'other-calendars', { page: 'calendar', section: 'other-calendars' }],
      ['accounts', 'addresses', { page: 'calendar', section: 'addresses' }],
      ['accounts', 'servers', { page: 'accounts', section: 'servers' }],
      ['desktop', 'files', { page: 'files', section: 'open' }],
      ['desktop', 'spelling', { page: 'desktop', section: 'spelling' }]
    ]
    for (const [tab, section, want] of cases)
      expect(resolveSettingsTarget(tab, section), String(tab)).toEqual(want)
    // Something unknown opens the first page rather than nothing
    expect(resolveSettingsTarget('nonsense')).toEqual({ page: 'accounts' })
  })

  it('indexes settings only on pages and in sections that exist', () => {
    for (const e of SETTINGS_INDEX) {
      const page = SETTINGS_PAGES.find((p) => p.id === e.page)
      expect(page, `${e.title}: page ${e.page}`).toBeTruthy()
      expect(
        page!.sections.some((s) => s.id === e.section),
        `${e.title}: section ${e.section}`
      ).toBe(true)
    }
  })
})

describe('Every setting that was in Settings still is', () => {
  const source = settingsSource()
  const indexed = new Set(SETTINGS_INDEX.flatMap((e) => e.keys ?? []))

  it.each(REACHABLE_BEFORE)('%s is in Settings, and its search finds it', (key) => {
    const needle = NEEDLE[key]
    if (needle) expect(source.includes(needle), needle).toBe(true)
    else expect(new RegExp(`\\b${key}\\b`).test(source), key).toBe(true)
    expect(indexed.has(key), `${key} isn't in the search index`).toBe(true)
  })

  it('names each setting in the index as its page does, in every language', () => {
    // Its name is its section's heading, a part of Hubbub's name, or the start of a string whose key is in
    // the source of Settings, in English and in Swedish alike (jumping to a setting finds it by its name)
    const sectionTitles = new Set<string>(SETTINGS_PAGES.flatMap((p) => p.sections.map((s) => s.title)))
    const featureNames = new Set<string>(FEATURES.map((f) => `features.${f.id}.name`))
    const shown = keysOf(resources.en.settings).filter((k) => source.includes(`'${k}'`))
    for (const e of SETTINGS_INDEX) {
      const named =
        sectionTitles.has(e.title) ||
        featureNames.has(e.title) ||
        shown.some((k) => (['en', 'sv'] as const).every((lng) => text(lng, k).startsWith(text(lng, e.title))))
      expect(named, e.title).toBe(true)
    }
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

describe('Searching Settings', () => {
  const first = (q: string, mac = true): string | undefined => {
    const r = searchSettings(q, mac)[0]
    return r && `${r.page}#${r.section}:${text('en', r.title)}`
  }
  const titles = (q: string, mac = true): string[] => searchSettings(q, mac).map((e) => text('en', e.title))

  it('finds settings by name, by other words, and by their page', () => {
    expect(first('dark')).toBe('appearance#theme:Theme')
    expect(first('cmd+k')).toBe('search#find-channel:Find channel also finds')
    expect(first('imap')).toBe('mail#account:Mail account')
    expect(first('smtp')).toBe('mail#account:Mail account')
    expect(first('signature')).toBe('mail#signatures:Signatures')
    expect(titles('icloud')).toEqual(expect.arrayContaining(['Calendars from elsewhere', 'Mail accounts']))
    expect(first('gmail')).toBe('mail#mail-accounts:Mail accounts')
    expect(first('app password')).toBe('mail#mail-accounts:Mail accounts')
    expect(first('organizer')).toBe('calendar#addresses:Your email addresses')
    expect(first('teams')).toBe('appearance#conversations:Message layout')
    expect(first('push to talk')).toBe('chat#devices:Push to talk')
    expect(first('vip')).toBe('notifications#focus:Focus time')
    expect(first('sieve')).toBe('mail#rules:Mail rules')
    expect(first('menu bar')).toBe('desktop#menubar:Menu bar icon')
    expect(first('Look up other people’s keys')).toBe('mail#security:Look up other people’s keys')
    expect(first("look up other people's")).toBe('mail#security:Look up other people’s keys')
    expect(first('powerpoint')).toBe('files#open:Opening files')
    expect(titles('default app')).toContain('Opening files')
  })

  it('puts names that start with what is typed first', () => {
    const found = titles('invitation')
    expect(found[0]).toBe('Invitations from mail')
    expect(found).toContain('After answering an invitation in a mail')
    expect(found).toContain('Count unanswered invitations')
  })

  it('needs every word, in any order', () => {
    expect(titles('mail notify')).toContain('New mail')
    expect(searchSettings('zzz notify', true)).toEqual([])
    expect(searchSettings('   ', true)).toEqual([])
  })

  it('leaves out what this system does not have', () => {
    expect(titles('background', true)).not.toContain('Keep running in the background')
    expect(titles('background', false)).toContain('Keep running in the background')
  })

  it('finds settings in Swedish by their names and other words, and still by the English ones', async () => {
    await i18next.changeLanguage('sv')
    try {
      expect(first('mörkt')).toBe('appearance#theme:Theme')
      expect(first('morkt')).toBe('appearance#theme:Theme')
      expect(first('dark')).toBe('appearance#theme:Theme')
      expect(first('tema')).toBe('appearance#theme:Theme')
      expect(first('stavning')).toBe('desktop#spelling:Check spelling')
      expect(first('standardapp')).toBe('files#open:Opening files')
      expect(first('fokustid')).toBe('notifications#focus:Focus time')
      expect(first('semester')).toBe('notifications#out-of-office:Out of office')
      expect(first('imap')).toBe('mail#account:Mail account')
      expect(titles('inbjudan')).toContain('After answering an invitation in a mail')
      expect(titles('läskvitto')).toEqual(['Ask for read receipts', 'When a message asks for a read receipt'])
    } finally {
      await i18next.changeLanguage('en')
    }
  })
})
