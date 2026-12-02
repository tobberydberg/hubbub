import type { MailQuery } from '@shared/mail'

// Mail's search box: free words are looked for in the sender, recipients and subject, and words like
// from:anna, subject:"audit findings", is:unread, has:attachment, label:work, before:2026-01-01 narrow it
// down. A leading "-" turns is: around (-is:unread is read mail).

/** The words of a search, "quoted words" kept together */
function tokens(text: string): string[] {
  const out: string[] = []
  const re = /(-?[a-z]+:)?"([^"]*)"?|\S+/gi
  for (const m of text.matchAll(re)) {
    if (m[2] !== undefined) out.push(`${m[1] ?? ''}${m[2]}`)
    else out.push(m[0])
  }
  return out.filter(Boolean)
}

/** A day as written (YYYY-MM-DD) at its start, in local time */
function day(v: string): number | undefined {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  if (!m) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? undefined : d.getTime()
}

/** What a search asks for; null when it asks for nothing */
export function parseQuery(text: string): MailQuery | null {
  const q: MailQuery = { text: [] }
  for (const token of tokens(text.trim())) {
    const m = /^(-?)([a-z]+):(.*)$/i.exec(token)
    if (!m || !m[3]) {
      q.text.push(token)
      continue
    }
    const not = m[1] === '-'
    const key = m[2].toLowerCase()
    const value = m[3]
    switch (key) {
      case 'from':
      case 'to':
      case 'cc':
      case 'subject':
      case 'body':
        q[key] = value
        break
      case 'label':
        q.label = value
        break
      case 'is': {
        const v = value.toLowerCase()
        if (v === 'unread') q.unread = !not
        else if (v === 'read') q.unread = not
        else if (v === 'starred' || v === 'flagged') q.starred = !not
        else if (v === 'answered' || v === 'replied') q.answered = !not
        else q.text.push(token)
        break
      }
      case 'has':
        if (/^attachments?$/i.test(value)) q.hasAttachment = true
        else q.text.push(token)
        break
      case 'before':
      case 'after': {
        const at = day(value)
        if (at === undefined) q.text.push(token)
        else if (key === 'before') q.before = at
        else q.after = at
        break
      }
      default:
        q.text.push(token)
    }
  }
  const asks = q.text.length || Object.keys(q).length > 1
  return asks ? q : null
}

/** The search as Nextcloud Mail's filter: its words, URL-encoded (its parser splits at spaces) */
export function nextcloudFilter(q: MailQuery | null): string {
  if (!q) return ''
  const enc = (v: string): string => encodeURIComponent(v)
  const parts: string[] = []
  const operators =
    q.from || q.to || q.cc || q.subject || q.body || q.label || q.before || q.after || q.hasAttachment
  if (q.text.length) {
    const words = q.text.join(' ')
    if (operators || q.unread !== undefined || q.starred !== undefined || q.answered !== undefined) {
      parts.push(`subject:${enc(words)}`)
    } else {
      // Only words: any of sender, recipients or subject
      parts.push(`subject:${enc(words)}`, `from:${enc(words)}`, `to:${enc(words)}`, 'match:anyof')
    }
  }
  if (q.from) parts.push(`from:${enc(q.from)}`)
  if (q.to) parts.push(`to:${enc(q.to)}`)
  if (q.cc) parts.push(`cc:${enc(q.cc)}`)
  if (q.subject) parts.push(`subject:${enc(q.subject)}`)
  if (q.body) parts.push(`body:${enc(q.body)}`)
  if (q.unread !== undefined) parts.push(q.unread ? 'is:unread' : 'is:read')
  if (q.starred !== undefined) parts.push(q.starred ? 'is:starred' : 'not:starred')
  if (q.answered !== undefined) parts.push(q.answered ? 'is:answered' : 'not:answered')
  if (q.hasAttachment) parts.push('flags:attachments')
  if (q.after) parts.push(`start:${Math.floor(q.after / 1000)}`)
  if (q.before) parts.push(`end:${Math.floor(q.before / 1000)}`)
  return parts.join(' ')
}
