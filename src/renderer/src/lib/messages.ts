import { ParticipantType, RoomType, type ChatMessage, type RichObjectParameter } from '@shared/talk-types'
import { mentionText, type DraftMention } from './draft-mentions'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

/**
 * Whether Talk lets you delete a message: your own, or someone else's as a moderator, except in a one-to-one
 * conversation, where both people are moderators but neither may delete the other's messages
 */
export function mayDelete(
  own: boolean,
  participantType: number | undefined,
  roomType: number | undefined
): boolean {
  if (own) return true
  const moderator = participantType === ParticipantType.Owner || participantType === ParticipantType.Moderator
  return moderator && roomType !== RoomType.OneToOne && roomType !== RoomType.OneToOneFormer
}

/** System messages that only carry an update to another message and must not be displayed. */
export const UPDATE_SYSTEM_MESSAGES = new Set([
  'message_deleted',
  'message_edited',
  'reaction',
  'reaction_deleted',
  'reaction_revoked',
  'poll_voted',
  'thread_created',
  'thread_renamed',
  'message_pinned',
  'message_unpinned'
])

/** System messages that are noise in a Mattermost-style timeline. */
export const QUIET_SYSTEM_MESSAGES = new Set(['call_joined', 'call_left', 'history_cleared'])

/**
 * The link scheme mentions become. Its random part is new each time Hubbub starts, so a message can't
 * make a link of its own look like a mention (say, of you, or with another name on someone's profile).
 */
export const MENTION_SCHEME = `hubbub-mention-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}:`

export function params(m: ChatMessage): Record<string, RichObjectParameter> {
  return Array.isArray(m.messageParameters) ? {} : m.messageParameters
}

export function reactions(m: ChatMessage): Record<string, number> {
  return Array.isArray(m.reactions) || !m.reactions ? {} : m.reactions
}

export function isExpired(m: ChatMessage, now = Date.now() / 1000): boolean {
  return !!m.expirationTimestamp && m.expirationTimestamp > 0 && m.expirationTimestamp < now
}

/** Whether the message should appear in a timeline at all. */
export function isDisplayable(m: ChatMessage): boolean {
  if (
    m.systemMessage &&
    (UPDATE_SYSTEM_MESSAGES.has(m.systemMessage) || QUIET_SYSTEM_MESSAGES.has(m.systemMessage))
  ) {
    return false
  }
  return !isExpired(m)
}

// Talk sets threadId on every message (the topmost parent's id, or its own id) and isThread on
// every message that belongs to a native thread (Talk 22+), root included.

/** True for replies inside a native Talk thread (which belong in the thread panel, not the channel). */
export function isThreadReply(m: ChatMessage): boolean {
  return !!m.isThread && !!m.threadId && m.threadId !== m.id
}

/** True for the first message of a native Talk thread. */
export function isThreadRoot(m: ChatMessage): boolean {
  return !!m.isThread && (!m.threadId || m.threadId === m.id)
}

/**
 * The message a reply chain or thread starts from. Talk 22+ sends the topmost parent as threadId;
 * older servers only send the direct parent, so walk up through `byId` when it is given.
 */
export function rootOf(m: ChatMessage, byId?: Record<number, ChatMessage>): number {
  let cur = m
  for (let depth = 0; depth < 50; depth++) {
    if (cur.threadId) return cur.threadId
    if (!isFullMessage(cur.parent)) return cur.id
    const up: ChatMessage | undefined = byId?.[cur.parent.id]
    if (!up) return cur.parent.id
    cur = up
  }
  return cur.id
}

/** Whether `m` belongs to the reply chain or thread started by `rootId` (excluding the root itself). */
export function belongsTo(m: ChatMessage, rootId: number, byId?: Record<number, ChatMessage>): boolean {
  return m.id !== rootId && rootOf(m, byId) === rootId
}

/**
 * Whether a message is hidden from the channel because it is shown in a thread instead.
 * With collapsed reply threads every reply is collapsed, as long as its root is loaded (so it can carry
 * the "N replies" footer); otherwise only replies inside native Talk threads are.
 */
export function isCollapsedReply(
  m: ChatMessage,
  byId: Record<number, ChatMessage>,
  opts: { collapseReplies: boolean; nativeThreads: boolean }
): boolean {
  if (opts.nativeThreads && isThreadReply(m)) return true
  if (!opts.collapseReplies || m.systemMessage) return false
  const root = rootOf(m, byId)
  return root !== m.id && !!byId[root]
}

export function isFullMessage(p: ChatMessage['parent']): p is ChatMessage {
  return !!p && !('deleted' in p && p.deleted === true && !('message' in p))
}

const PLACEHOLDER = /\{([a-z0-9_-]+)\}/gi

const MENTION_TYPES = new Set([
  'user',
  'guest',
  'user-group',
  'group',
  'call',
  'federated_user',
  'circle',
  'email'
])

function escapeMarkdownLabel(s: string): string {
  return s.replace(/[[\]\\*_`]/g, (c) => `\\${c}`)
}

export interface RenderableMessage {
  /** Markdown with mentions turned into MENTION_SCHEME links */
  markdown: string
  /** File attachments referenced by the message */
  files: RichObjectParameter[]
  /** Whether the current user (or everyone) is mentioned */
  mentionsSelf: boolean
  /** A Talk poll shared into the chat */
  poll?: { id: string; name: string }
}

export function toRenderable(m: ChatMessage, selfId: string | undefined): RenderableMessage {
  const p = params(m)
  const files: RichObjectParameter[] = []
  let mentionsSelf = false
  let poll: RenderableMessage['poll']

  const markdown = m.message.replace(PLACEHOLDER, (whole, key: string) => {
    const param = p[key]
    if (!param) return whole
    if (param.type === 'file') {
      files.push(param)
      return ''
    }
    if (param.type === 'talk-poll') {
      poll = { id: param.id, name: param.name }
      return ''
    }
    if (MENTION_TYPES.has(param.type)) {
      const isSelf = (param.type === 'user' && param.id === selfId) || param.type === 'call'
      if (isSelf) mentionsSelf = true
      const href = `${MENTION_SCHEME}${param.type}/${encodeURIComponent(param.id)}${isSelf ? '/self' : ''}`
      return `[@${escapeMarkdownLabel(param.name)}](${href})`
    }
    if (param.link) return `[${escapeMarkdownLabel(param.name)}](${param.link})`
    return param.name
  })

  // Captions arrive as messages without a {file} placeholder but with a file parameter
  for (const param of Object.values(p)) {
    if (param.type === 'file' && !files.includes(param)) files.push(param)
  }

  return { markdown: markdown.trim(), files, mentionsSelf, poll }
}

/** Plain text rendering for notifications, previews and system messages. */
export function toPlainText(m: ChatMessage): string {
  const p = params(m)
  return m.message
    .replace(PLACEHOLDER, (whole, key: string) => {
      const param = p[key]
      if (!param) return whole
      return MENTION_TYPES.has(param.type) && m.systemMessage === '' ? `@${param.name}` : param.name
    })
    .trim()
}

/** Markdown's marks left out, for one-line previews (pinned bar, quotes, notifications): **a** → a */
export function withoutMarkdown(text: string): string {
  return text
    .replace(/```[\w-]*\n?/g, '')
    .replace(/!?\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/(\*\*|__|~~)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/(^|[\s(])([*_])(?=\S)([^*_\n]*?\S)\2(?=[\s).,!?:;]|$)/gm, '$1$3')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^ {0,3}(?:#{1,6} +|> ?)/gm, '')
}

/** A message as a one-line preview: names for mentions and files, without Markdown's marks */
export function previewText(m: ChatMessage): string {
  return withoutMarkdown(toPlainText(m))
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u

export function isEmojiOnly(text: string): boolean {
  const t = text.trim()
  if (!t || /^[\d#*\s]+$/.test(t)) return false
  return EMOJI_ONLY.test(t) && [...t.replace(/\s/g, '')].length <= 24
}

const GROUP_WINDOW_SECONDS = 5 * 60

/** Mattermost collapses consecutive posts from the same author into one block. */
export function continuesGroup(prev: ChatMessage | undefined, cur: ChatMessage): boolean {
  if (!prev) return false
  if (prev.systemMessage || cur.systemMessage) return false
  if (prev.actorType !== cur.actorType || prev.actorId !== cur.actorId) return false
  if (cur.timestamp - prev.timestamp > GROUP_WINDOW_SECONDS) return false
  if (isFullMessage(cur.parent) && !isThreadReply(cur)) return false
  return isSameDay(prev.timestamp, cur.timestamp)
}

export function isSameDay(a: number, b: number): boolean {
  const da = new Date(a * 1000)
  const db = new Date(b * 1000)
  return (
    da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate()
  )
}

export function formatTime(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
}

export function formatDateSeparator(ts: number, now = new Date()): string {
  const d = new Date(ts * 1000)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diffDays = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  if (diffDays === 0) return t('chat:time.today')
  if (diffDays === 1) return t('chat:time.yesterday')
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString(dateLocale(), opts)
}

export function formatRelative(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now / 1000 - ts)
  if (diff < 60) return t('chat:time.justNow')
  if (diff < 3600) return t('chat:time.minutesAgo', { count: Math.floor(diff / 60) })
  if (diff < 86_400) return t('chat:time.hoursAgo', { count: Math.floor(diff / 3600) })
  return formatDateSeparator(ts)
}

export function formatFullDate(ts: number): string {
  return new Date(ts * 1000).toLocaleString(dateLocale(), { dateStyle: 'full', timeStyle: 'short' })
}

export function formatBytes(size: number | string | undefined): string {
  const n = Number(size)
  if (!Number.isFinite(n) || n <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = n
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

/** A random 64-character hex string, as Talk expects for referenceId. */
export function newReferenceId(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Initials for avatar placeholders. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

const AVATAR_COLORS = [
  '#1c58d9',
  '#3db887',
  '#e07315',
  '#9b4dca',
  '#d24b4e',
  '#0a8a9c',
  '#c43e8a',
  '#6b7b0c',
  '#5d6ab9'
]

export function colorFor(key: string): string {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

/** Converts a message back to the text a user would type, e.g. for editing. Returns null if not editable. */
/**
 * A message as the message box shows it for editing: mentions by name, with what they stand for (see
 * draft-mentions.ts); null when it can't be edited
 */
export function toEditableWithNames(m: ChatMessage): { text: string; mentions: DraftMention[] } | null {
  const ids = toEditableText(m)
  if (ids === null) return null
  const p = params(m)
  let mentions: DraftMention[] = []
  const text = m.message.replace(PLACEHOLDER, (whole, key: string) => {
    const param = p[key]
    if (!param) return whole
    if (param.type === 'call') return '@all'
    if (MENTION_TYPES.has(param.type)) {
      const id = typeof param.mention === 'string' ? param.mention : param.id
      const added = mentionText(mentions, param.name, /[\s/]/.test(id) ? `@"${id}"` : `@${id}`)
      mentions = added.mentions
      return added.text
    }
    return param.name
  })
  return { text, mentions }
}

export function toEditableText(m: ChatMessage): string | null {
  const p = params(m)
  // Files and polls can't be edited
  if (Object.values(p).some((x) => x.type === 'file' || x.type === 'talk-poll')) return null
  return m.message.replace(PLACEHOLDER, (whole, key: string) => {
    const param = p[key]
    if (!param) return whole
    if (param.type === 'call') return '@all'
    if (MENTION_TYPES.has(param.type)) {
      const id = typeof param.mention === 'string' ? param.mention : param.id
      return /[\s/]/.test(id) ? `@"${id}"` : `@${id}`
    }
    return param.name
  })
}
