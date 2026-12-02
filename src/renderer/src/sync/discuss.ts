import type { MailAddress, MailSummary } from '@shared/mail'
import { RoomType, type ChatMessage } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import { escapeHtml } from '@renderer/lib/mail-compose'
import { mailSummary, transcriptLine } from '@renderer/lib/discuss'
import { roomTitle } from '@renderer/lib/rooms'
import { chatKey, hasFeature, showToast, useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { openRoom, postFiles, sendMessage } from './actions'
import { myAddresses } from './calendar'
import { backendOf, newMessage, showMail } from './mail'
import { pinMessage } from './messaging'
import { emailsOf, userOf } from './person'
import { loadDirectory } from './people'
import { getSync } from './engine'

// Between mail and chat. A mail thread taken to a conversation (new or existing): the people in the
// thread who are on the server are added, the others invited as guests by mail, and the conversation
// starts with what the mail is (who, when, the subject and the beginning) and the mail itself as an .eml
// file, pinned where Talk pins. The other way round, chat messages chosen become a mail: a transcript
// with names and times, files as links, to the conversation's people.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export interface ThreadPerson {
  email: string
  name?: string
  /** Their user on the server, when they have one */
  userId?: string
}

/** Everyone in a mail thread but you: senders and recipients, each once, with their server user if any */
export async function threadPeople(accountId: string, messages: MailSummary[]): Promise<ThreadPerson[]> {
  const mine = new Set([
    ...myAddresses(accountId).map((e) => e.toLowerCase()),
    ...(useMail.getState().accounts[accountId]?.accounts ?? []).flatMap((a) =>
      a.identities.map((i) => i.email.toLowerCase())
    )
  ])
  const seen = new Map<string, ThreadPerson>()
  for (const m of messages)
    for (const a of [...m.from, ...m.to, ...m.cc]) {
      const email = a.email.toLowerCase()
      if (!email || mine.has(email) || seen.has(email)) continue
      seen.set(email, { email, ...(a.name ? { name: a.name } : {}) })
    }
  const people = [...seen.values()]
  const directory = await loadDirectory(accountId).catch(() => null)
  await Promise.all(
    people.map(async (p) => {
      // A server user: from your contacts, the server's people, or the server asked by the address
      let id =
        (await userOf(accountId, p.email).catch(() => undefined)) ??
        directory?.people.find((u) => u.subline?.toLowerCase() === p.email)?.id
      if (!id) {
        const found = await talk(accountId)
          .autocompleteUsers(p.email, 5)
          .catch(() => [])
        // The server finds users by their address; it shows it as the subline or the unique name
        const users = found.filter((r) => r.source === 'users')
        const named = (r: (typeof users)[number]): string =>
          (
            r.subline ||
            (r as { shareWithDisplayNameUnique?: string }).shareWithDisplayNameUnique ||
            ''
          ).toLowerCase()
        id = (users.find((r) => named(r) === p.email) ?? (users.length === 1 ? users[0] : undefined))?.id
      }
      if (id) p.userId = id
    })
  )
  return people
}

const fileName = (subject: string): string =>
  `${
    (subject || 'message')
      .replace(/[/\\:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'message'
  }.eml`

/**
 * Takes a mail thread to a conversation: a new one named after the subject, or one there is. Returns the
 * conversation's token, or null when it didn't go.
 */
export async function discussInChat(
  accountId: string,
  messages: MailSummary[],
  opts: {
    /** A conversation there is, or none for a new one with this name */
    token?: string
    name: string
    people: ThreadPerson[]
    attach: boolean
    pin: boolean
  }
): Promise<string | null> {
  const latest = [...messages].sort((a, b) => b.date - a.date)[0]
  if (!latest) return null
  const api = talk(accountId)
  const guests = opts.people.filter((p) => !p.userId)
  const users = opts.people.filter((p) => p.userId)
  try {
    let token = opts.token
    if (!token) {
      const room = await api.createRoom({
        roomType: guests.length ? RoomType.Public : RoomType.Group,
        roomName: opts.name.trim() || latest.subject || 'Mail'
      })
      token = room.token
    } else if (guests.length) {
      const room = useApp.getState().accounts[accountId]?.rooms[token]
      // Guests by mail come in through the conversation's link
      if (room && room.type !== RoomType.Public) await api.setPublic(token, true)
    }
    const failed: string[] = []
    for (const u of users)
      await api.addParticipant(token, u.userId!, 'users').catch(() => failed.push(u.name || u.email))
    for (const g of guests)
      await api.addParticipant(token, g.email, 'emails').catch(() => failed.push(g.name || g.email))
    await getSync(accountId)?.refreshRooms()
    const body = await backendOf(accountId)
      .body(latest, false)
      .catch(() => null)
    await sendMessage(accountId, token, mailSummary(latest, body?.text ?? ''))
    if (opts.attach) {
      const source = await window.hubbub.mail.source(accountId, backendOf(accountId).source(latest))
      const name = fileName(latest.subject)
      const file = new File([source], name, { type: 'message/rfc822' })
      const sent = await postFiles(accountId, token, [
        { id: crypto.randomUUID(), name, size: file.size, file }
      ])
      if (!sent.failed.length && opts.pin) await pinFile(accountId, token, name)
    }
    openRoom(accountId, token)
    if (failed.length) showToast(`Not added: ${failed.join(', ')}`, 'error')
    return token
  } catch (err) {
    showToast(`The conversation couldn’t be started: ${errorText(err)}`, 'error')
    return null
  }
}

/** Pins the file just shared (by its name), where Talk pins messages */
async function pinFile(accountId: string, token: string, name: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  if (!hasFeature(a, 'pinned-messages')) return
  const page = await talk(accountId)
    .messages(token, { lookIntoFuture: false, limit: 10 })
    .catch(() => null)
  const posted = page?.messages.find((m) => {
    const p = m.messageParameters
    const file = p && !Array.isArray(p) ? (p as Record<string, { name?: string }>).file : undefined
    return file?.name === name
  })
  if (posted) await pinMessage(accountId, token, posted)
}

/** Chat messages as a mail: a transcript with names and times, files as links, to the conversation's people */
export async function mailMessages(accountId: string, token: string, ids: number[]): Promise<void> {
  const s = useApp.getState()
  const chat = s.chats[chatKey(accountId, token)]
  const room = s.accounts[accountId]?.rooms[token]
  const msgs = ids
    .map((id) => chat?.byId[id])
    .filter((m): m is ChatMessage => !!m)
    .sort((a, b) => a.id - b.id)
  if (!msgs.length) return
  const lines = msgs.map((m) => transcriptLine(m))
  const to: MailAddress[] = []
  try {
    const self = s.accounts[accountId]?.user?.id
    const participants = await talk(accountId).participants(token)
    for (const p of participants) {
      if (p.actorType === 'users' && p.actorId !== self) {
        const [email] = await emailsOf(accountId, { userId: p.actorId, name: p.displayName })
        if (email) to.push({ email, name: p.displayName })
      } else if (p.actorType === 'emails' && p.invitedActorId)
        to.push({ email: p.invitedActorId, ...(p.displayName ? { name: p.displayName } : {}) })
    }
  } catch {
    // Addressed by hand then
  }
  const title = room ? roomTitle(room, s.accounts[accountId]?.user?.displayname) : 'the chat'
  const intro = `From ${title}:`
  const html = `<p>${escapeHtml(intro)}</p>${lines
    .map(
      (l) =>
        `<p><span style="color:#666">${escapeHtml(l.time)}</span> <b>${escapeHtml(l.name)}</b><br>${l.html}</p>`
    )
    .join('')}<div><br></div>`
  const text = `${intro}\n\n${lines.map((l) => `[${l.time}] ${l.name}:\n${l.text}`).join('\n\n')}\n`
  await newMessage(accountId, { to, subject: `From ${title}`, startHtml: html, text })
  showMail(accountId)
}

export { mailSummary }
