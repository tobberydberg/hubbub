import { describe, expect, it } from 'vitest'
import type { MailSummary } from '@shared/mail'
import type { ChatMessage } from '@shared/talk-types'
import { mailSummary, transcriptLine } from './discuss'

describe('mail to chat', () => {
  const m = {
    subject: 'Budget 2027',
    from: [{ name: 'Anna Berg', email: 'anna@example.test' }],
    date: new Date(2026, 11, 2, 9, 30).getTime()
  } as MailSummary

  it('starts with who, when, the subject and the beginning, quoted, mentioning nobody', () => {
    const s = mailSummary(m, 'Hi @all,\n\n\n\nhere are the numbers.')
    expect(s.split('\n')[0]).toBe('**Mail: Budget 2027**')
    expect(s).toContain('From Anna Berg, ')
    expect(s).toContain('> Hi ＠all,')
    expect(s).toContain('> here are the numbers.')
    expect(s).not.toContain('@all')
  })

  it('cuts a long mail', () => {
    expect(mailSummary(m, 'x'.repeat(900))).toContain(`${'x'.repeat(500)}…`)
  })
})

describe('chat to mail', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage =>
    ({
      id: 1,
      actorType: 'users',
      actorId: 'anna',
      actorDisplayName: 'Anna Berg',
      timestamp: 1_796_000_000,
      message: 'See <this> & that',
      messageParameters: [],
      systemMessage: '',
      ...over
    }) as unknown as ChatMessage

  it('gives each message its time and name, escaped in HTML', () => {
    const l = transcriptLine(msg({}))
    expect(l.name).toBe('Anna Berg')
    expect(l.text).toBe('See <this> & that')
    expect(l.html).toBe('See &lt;this&gt; &amp; that')
    expect(l.time).toBeTruthy()
  })

  it('turns a file into its link', () => {
    const l = transcriptLine(
      msg({
        message: '{file}',
        messageParameters: {
          file: { type: 'file', id: '9', name: 'plan.pdf', link: 'https://cloud.example.test/f/9' }
        }
      } as unknown as Partial<ChatMessage>)
    )
    expect(l.text).toBe('plan.pdf: https://cloud.example.test/f/9')
    expect(l.html).toContain('<a href="https://cloud.example.test/f/9">plan.pdf</a>')
  })
})
