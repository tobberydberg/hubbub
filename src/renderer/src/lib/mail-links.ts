import { escapeHtml } from './mail-compose'
import { formatBytes } from './messages'
import { dateLocale } from '@renderer/lib/locale'

// Large files sent as links in mail: the block the text gets, and the links' passwords.

/** What the text needs of a link */
export interface LinkedFile {
  name: string
  size: number
  url: string
  /** ms; null when it doesn't end */
  expires: number | null
  password?: string
}

/** A password for a link: easy to read out, no look-alike characters */
export function linkPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((b) => chars[b % chars.length]).join('')
}

const until = (ms: number): string =>
  new Date(ms).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' })

/** The link as it goes into the text: name, size, until when, and that it's password protected */
export function linkBlock(link: LinkedFile): { html: string; text: string } {
  const notes = [
    link.expires ? `Download link, until ${until(link.expires)}` : 'Download link',
    link.password ? 'password protected (the password comes separately)' : ''
  ].filter(Boolean)
  // The address shows as well, so the plain-text part of the mail has it too
  const html =
    `<div class="hubbub-link-file" style="margin:8px 0;padding:8px 12px;border:1px solid #d0d4dc;border-radius:6px">` +
    `📎 <b>${escapeHtml(link.name)}</b> (${formatBytes(link.size)})<br>` +
    `<a href="${escapeHtml(link.url)}">${escapeHtml(link.url)}</a><br>` +
    `<span style="color:#666;font-size:90%">${escapeHtml(notes.join(', '))}</span></div>`
  const text = `📎 ${link.name} (${formatBytes(link.size)}): ${link.url}\n   ${notes.join(', ')}`
  return { html, text }
}
