import { describe, expect, it, vi } from 'vitest'
import en from '../renderer/src/locales/en/main.json'
import sv from '../renderer/src/locales/sv/main.json'

// What the main process says to the window (errors, and the statuses of signed and encrypted mail) comes in
// the window's language (locales/<language>/main.json, "polish2"), and the words other parts recognise
// again are recognised in either language.

vi.mock('electron', () => ({ app: { getPreferredSystemLanguages: () => ['en-US'] } }))
vi.mock('./storage', () => ({
  readJson: () => ({}),
  writeJson: () => undefined,
  encryptSecret: (s: string) => ({ value: s, encrypted: false }),
  decryptSecret: (s: string) => s
}))

const { mt, setMainLanguage } = await import('./i18n')
const { describeImapError } = await import('./imap')
const { MAYBE_SENT, sendFailure } = await import('./mail-send-errors')

const vars = (text: string): string[] => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort()

describe('the main process’s texts for the window', () => {
  it('are in English and Swedish, each with the same blanks to fill', () => {
    for (const [group, keys] of Object.entries(en.polish2)) {
      const other = (sv.polish2 as Record<string, Record<string, string>>)[group]
      for (const [key, text] of Object.entries(keys as Record<string, string>)) {
        expect(other?.[key], `${group}.${key}`).toBeTruthy()
        expect(vars(other[key]), `${group}.${key}`).toEqual(vars(text))
      }
    }
  })

  it('follow the window’s language', () => {
    setMainLanguage('sv')
    expect(describeImapError({ authenticationFailed: true })).toBe(
      'Användarnamnet eller lösenordet godtogs inte'
    )
    expect(describeImapError({ code: 'ENOTFOUND' }, true)).toBe('Servern för utgående e-post hittades inte')
    expect(mt('polish2.mail.fileTooBig', { name: 'a.pdf' })).toBe('a.pdf är för stor')
    setMainLanguage('en')
    expect(describeImapError({ code: 'ETIMEOUT' })).toBe('The server stopped answering')
    expect(describeImapError({ code: 'ECONNREFUSED' }, true)).toBe(
      'The server for sending refused the connection; check the port'
    )
    // Anything else as the server said it
    expect(describeImapError({ responseText: 'Mailbox is full' })).toBe('Mailbox is full')
  })

  it('that say a message may have gone out are known again in either language', () => {
    expect(MAYBE_SENT).toBe(en.polish2.mail.maybeSent)
    for (const words of [en, sv]) {
      const said = words.polish2.mail.lostWhileHanding.replace('{{maybeSent}}', words.polish2.mail.maybeSent)
      expect(sendFailure(new Error(said)), said).toBe('maybe-sent')
    }
  })

  it('that say a mail server couldn’t be reached are known again in either language', () => {
    for (const words of [en, sv])
      for (const key of ['notFound', 'refused', 'noAnswer', 'stopped'] as const)
        for (const said of [words.polish2.imap[key], words.polish2.imap[`${key}Sending`]])
          expect(sendFailure(new Error(said)), said).toBe('not-sent')
    expect(sendFailure(new Error(sv.polish2.imap.authFailed))).toBe('refused')
  })
})
