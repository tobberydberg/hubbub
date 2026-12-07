import type { MailSummary } from '@shared/mail'
import type { ChatMessage } from '@shared/talk-types'
import { escapeHtml } from './mail-compose'
import { toPlainText } from './messages'
import { dateLocale } from '@renderer/lib/locale'

// Between mail and chat: what a conversation started from a mail begins with, and chat messages as lines of a
// mail's transcript.

const when = (ms: number): string =>
  new Date(ms).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })

/** What the conversation starts with: the mail's sender, date, subject and beginning */
export function mailSummary(m: MailSummary, text: string): string {
  // An @ in the mail mustn't mention anyone in the conversation
  const safe = (s: string): string => s.replace(/@/g, '＠')
  const from = m.from.map((a) => a.name || a.email).join(', ')
  const clean = text.replace(/\n{3,}/g, '\n\n').trim()
  const excerpt = clean.length > 500 ? `${clean.slice(0, 500)}…` : clean
  return [
    `**Mail: ${safe(m.subject || '(no subject)')}**`,
    `From ${safe(from)}, ${when(m.date)}`,
    excerpt
      ? `\n${safe(excerpt)
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n')}`
      : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** One chat message as a line of a mail: when, who, and the text (a file as its link) */
export function transcriptLine(m: ChatMessage): { time: string; name: string; text: string; html: string } {
  const time = new Date(m.timestamp * 1000).toLocaleString(dateLocale(), {
    dateStyle: 'short',
    timeStyle: 'short'
  })
  const name = m.actorDisplayName || 'Guest'
  const p = m.messageParameters && !Array.isArray(m.messageParameters) ? m.messageParameters : {}
  const file = (p as Record<string, { name?: string; link?: string }>).file
  if (file?.link) {
    const caption = m.message && m.message !== '{file}' ? toPlainText(m) : ''
    return {
      time,
      name,
      text: `${file.name}: ${file.link}${caption ? `\n${caption}` : ''}`,
      html: `📎 <a href="${escapeHtml(file.link)}">${escapeHtml(file.name ?? 'file')}</a>${
        caption ? `<br>${escapeHtml(caption)}` : ''
      }`
    }
  }
  const text = toPlainText(m)
  return { time, name, text, html: escapeHtml(text).replace(/\n/g, '<br>') }
}
