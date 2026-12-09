// Every language’s strings, by namespace: one JSON file per part of Hubbub (locales/<language>/<part>.json).
// English is the source; the types of the keys come from it (i18next.d.ts), and locales.test.ts checks that
// every other language has the same keys with the same {{variables}}. A new namespace goes here and in NAMESPACES.

import en_common from '../locales/en/common.json'
import en_chat from '../locales/en/chat.json'
import en_calls from '../locales/en/calls.json'
import en_mail from '../locales/en/mail.json'
import en_calendar from '../locales/en/calendar.json'
import en_files from '../locales/en/files.json'
import en_tasks from '../locales/en/tasks.json'
import en_notes from '../locales/en/notes.json'
import en_contacts from '../locales/en/contacts.json'
import en_today from '../locales/en/today.json'
import en_assistant from '../locales/en/assistant.json'
import en_settings from '../locales/en/settings.json'
import en_modals from '../locales/en/modals.json'
import en_main from '../locales/en/main.json'
import en_notices from '../locales/en/notices.json'
import en_shortcuts from '../locales/en/shortcuts.json'
import en_deck from '../locales/en/deck.json'
import sv_common from '../locales/sv/common.json'
import sv_chat from '../locales/sv/chat.json'
import sv_calls from '../locales/sv/calls.json'
import sv_mail from '../locales/sv/mail.json'
import sv_calendar from '../locales/sv/calendar.json'
import sv_files from '../locales/sv/files.json'
import sv_tasks from '../locales/sv/tasks.json'
import sv_notes from '../locales/sv/notes.json'
import sv_contacts from '../locales/sv/contacts.json'
import sv_today from '../locales/sv/today.json'
import sv_assistant from '../locales/sv/assistant.json'
import sv_settings from '../locales/sv/settings.json'
import sv_modals from '../locales/sv/modals.json'
import sv_main from '../locales/sv/main.json'
import sv_notices from '../locales/sv/notices.json'
import sv_shortcuts from '../locales/sv/shortcuts.json'
import sv_deck from '../locales/sv/deck.json'

export const NAMESPACES = [
  'common',
  'chat',
  'calls',
  'mail',
  'calendar',
  'files',
  'tasks',
  'notes',
  'contacts',
  'today',
  'assistant',
  'settings',
  'modals',
  'main',
  'notices',
  'shortcuts',
  'deck'
] as const

export type Namespace = (typeof NAMESPACES)[number]

export const resources = {
  en: {
    common: en_common,
    chat: en_chat,
    calls: en_calls,
    mail: en_mail,
    calendar: en_calendar,
    files: en_files,
    tasks: en_tasks,
    notes: en_notes,
    contacts: en_contacts,
    today: en_today,
    assistant: en_assistant,
    settings: en_settings,
    modals: en_modals,
    main: en_main,
    notices: en_notices,
    shortcuts: en_shortcuts,
    deck: en_deck
  },
  sv: {
    common: sv_common,
    chat: sv_chat,
    calls: sv_calls,
    mail: sv_mail,
    calendar: sv_calendar,
    files: sv_files,
    tasks: sv_tasks,
    notes: sv_notes,
    contacts: sv_contacts,
    today: sv_today,
    assistant: sv_assistant,
    settings: sv_settings,
    modals: sv_modals,
    main: sv_main,
    notices: sv_notices,
    shortcuts: sv_shortcuts,
    deck: sv_deck
  }
}
