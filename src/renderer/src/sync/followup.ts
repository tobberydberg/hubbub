import { t } from '@renderer/i18n'
import { create } from 'zustand'
import type { MailSummary } from '@shared/mail'
import type { ChatMessage } from '@shared/talk-types'
import { notes } from '@renderer/api/notes'
import { talk, type UpcomingReminder } from '@renderer/api/talk'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { dueFrom, tickActionItem, type FollowItem } from '@renderer/lib/followup'
import { parseQuery } from '@renderer/lib/mail-query'
import { mailKey } from '@renderer/lib/mail-threads'
import { actionItems, isMine, MEETING_CATEGORY } from '@renderer/lib/meeting-notes'
import { toPlainText } from '@renderer/lib/messages'
import type { Task } from '@renderer/lib/tasks'
import { showToast, useApp } from '@renderer/store/app'
import { serverHasTalk } from '@renderer/lib/server-parts'
import { jumpToMessage, messageLink, showView } from './actions'
import { openEvent, openInvitations, showCalendar } from './calendar'
import { calendarOn } from './calendar-access'
import { featureOn, hasMail, hasNotes } from './features'
import { backendOf, searchMail, setStarred, showMail, snoozeMessages, unsnoozeMessages } from './mail'
import { mailServerKey, onceHere } from './mail-added'
import { removeReminder } from './messaging'
import { openNote } from './notes'
import { openMailMessage } from './person'
import { addTask, followUpList, loadTasks, setTaskDone, setTaskDue, useTasks } from './tasks'
import { dateLocale } from '@renderer/lib/locale'

// The Follow up list, gathered from where things are: mail you starred or snoozed, chat reminders, the tasks
// in your list "Follow up" (made the first time something goes into it), invitations not answered, and your
// open action items in meeting notes. Each can be done, given another date, snoozed or opened where it is.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export type FollowEntry = FollowItem &
  (
    | { source: 'mail-starred' | 'mail-snoozed'; mail: MailSummary }
    | { source: 'reminder'; reminder: UpcomingReminder }
    | { source: 'task'; task: Task }
    | { source: 'invitation'; event: CalendarEvent }
    | { source: 'action'; noteId: number; text: string }
  )

interface FollowState {
  items: FollowEntry[]
  loading: boolean
  loaded: boolean
  errors: string[]
}

export const useFollowUp = create<{ accounts: Record<string, FollowState> }>(() => ({ accounts: {} }))

const set = (accountId: string, p: Partial<FollowState>): void =>
  useFollowUp.setState((s) => ({
    accounts: {
      ...s.accounts,
      [accountId]: {
        ...(s.accounts[accountId] ?? { items: [], loading: false, loaded: false, errors: [] }),
        ...p
      }
    }
  }))

/** How many things are due today or overdue, for the sidebar */
export function useFollowUpDue(accountId: string | undefined): number {
  const items = useFollowUp((s) => (accountId ? s.accounts[accountId]?.items : undefined))
  if (!items) return 0
  const end = new Date()
  end.setHours(24, 0, 0, 0)
  return items.filter((i) => i.due !== null && i.due < end.getTime()).length
}

const MAIL_CAP = 25

async function mailItems(accountId: string): Promise<FollowEntry[]> {
  if (!featureOn('mail') || !(await hasMail(accountId).catch(() => false))) return []
  const backend = backendOf(accountId)
  const out: FollowEntry[] = []
  for (const acc of await backend.accounts()) {
    // An added account shown with more servers is followed up in one
    if (!onceHere(accountId, acc.id)) continue
    const folders = await backend.folders(acc.id)
    for (const role of ['inbox', 'archive'] as const) {
      const folder = folders.find((f) => f.role === role)
      if (!folder) continue
      const list = await backend
        .list(folder, undefined, parseQuery('is:starred'))
        .catch(() => ({ messages: [] }))
      for (const m of list.messages.slice(0, MAIL_CAP))
        out.push({
          key: `mail:${mailKey(m)}`,
          source: 'mail-starred',
          title: m.subject || t('notices:followup.noSubject'),
          sub: t('notices:followup.starredFrom', { name: m.from[0]?.name || m.from[0]?.email || '?' }),
          due: null,
          mail: m
        })
    }
    const snoozed = folders.find((f) => f.role === 'snoozed')
    if (snoozed) {
      const until = await window.hubbub.mail
        .snoozed(mailServerKey(accountId, acc.id))
        .catch(() => ({}) as Record<number, number>)
      const list = await backend.list(snoozed, undefined, null).catch(() => ({ messages: [] }))
      for (const m of list.messages.slice(0, MAIL_CAP)) {
        const src = backend.source(m)
        const at = src.kind === 'imap' ? until[src.uid] : undefined
        out.push({
          key: `mail:${mailKey(m)}`,
          source: 'mail-snoozed',
          title: m.subject || t('notices:followup.noSubject'),
          sub: t('notices:followup.snoozedFrom', { name: m.from[0]?.name || m.from[0]?.email || '?' }),
          due: at ?? null,
          mail: m
        })
      }
    }
  }
  return out
}

async function reminderItems(accountId: string): Promise<FollowEntry[]> {
  const a = useApp.getState().accounts[accountId]
  // Talk's "remind me later": none on a server without Talk
  if (!serverHasTalk(a)) return []
  const list = await talk(accountId).upcomingReminders()
  return list.map((r) => ({
    key: `reminder:${r.roomToken}/${r.messageId}`,
    source: 'reminder' as const,
    title: plain(r),
    sub: a?.rooms[r.roomToken]
      ? t('notices:followup.reminderIn', { name: r.actorDisplayName, room: a.rooms[r.roomToken].displayName })
      : t('notices:followup.reminder', { name: r.actorDisplayName }),
    due: r.reminderTimestamp * 1000,
    reminder: r
  }))
}

const plain = (r: UpcomingReminder): string => {
  const params = Array.isArray(r.messageParameters) ? {} : r.messageParameters
  const text = r.message.replace(/\{([^}]+)\}/g, (_, k: string) => params[k]?.name ?? '')
  return text.length > 120 ? `${text.slice(0, 117)}…` : text || t('notices:followup.aMessage')
}

async function taskItems(accountId: string): Promise<FollowEntry[]> {
  const list = await followUpList(accountId, false)
  if (!list) return []
  const tasks = (useTasks.getState().accounts[accountId]?.tasks ?? []).filter((t) => t.listHref === list.href)
  return tasks.map((task) => ({
    key: `task:${task.href}`,
    source: 'task' as const,
    title: task.title,
    sub: task.description?.split('\n')[0]?.slice(0, 100) || t('notices:followup.task'),
    due: task.due ?? null,
    allDay: task.dueAllDay,
    task
  }))
}

function invitationItems(accountId: string): FollowEntry[] {
  if (!calendarOn(accountId)) return []
  return openInvitations(accountId).map((e) => ({
    key: `invitation:${e.id}`,
    source: 'invitation' as const,
    title: e.title,
    sub: e.organizer
      ? t('notices:followup.invitationFrom', { name: e.organizer.name || e.organizer.email })
      : t('notices:followup.invitation'),
    due: e.start,
    event: e
  }))
}

/** Your open action items in the meeting notes of the last two months */
async function actionItemsOf(accountId: string): Promise<FollowEntry[]> {
  if (!featureOn('notes') || !hasNotes(accountId)) return []
  const user = useApp.getState().accounts[accountId]?.user
  if (!user) return []
  const api = notes(accountId)
  const since = Date.now() / 1000 - 60 * 86_400
  const recent = (await api.list())
    .filter((n) => n.category === MEETING_CATEGORY && n.modified >= since)
    .sort((a, b) => b.modified - a.modified)
    .slice(0, 15)
  const out: FollowEntry[] = []
  for (const n of recent) {
    const note = await api.get(n.id).catch(() => null)
    if (!note?.content) continue
    // The meeting's day starts the title (2026-12-02 …); else when the note was written
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(note.title)
    const held = m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : note.modified * 1000
    for (const item of actionItems(note.content)) {
      if (item.done || !isMine(item, { id: user.id, name: user.displayname ?? '' })) continue
      out.push({
        key: `action:${n.id}/${item.text}`,
        source: 'action',
        title: item.text,
        sub: t('notices:followup.actionItem', { title: note.title.replace(/^\d{4}-\d{2}-\d{2}\s+/, '') }),
        due: dueFrom(item.due, held),
        allDay: true,
        noteId: n.id,
        text: item.text
      })
    }
  }
  return out
}

/** Gathers the list again, part by part (a part that can't be read is said, the rest still shows) */
export async function loadFollowUp(accountId: string): Promise<void> {
  set(accountId, { loading: true })
  if (calendarOn(accountId)) await loadTasks(accountId).catch(() => undefined)
  const parts: [string, () => Promise<FollowEntry[]> | FollowEntry[]][] = [
    [t('notices:followup.parts.mail'), () => mailItems(accountId)],
    [t('notices:followup.parts.reminders'), () => reminderItems(accountId)],
    [t('notices:followup.parts.tasks'), () => taskItems(accountId)],
    [t('notices:followup.parts.invitations'), () => invitationItems(accountId)],
    [t('notices:followup.parts.meetingNotes'), () => actionItemsOf(accountId)]
  ]
  const results = await Promise.all(
    parts.map(async ([name, fn]) => {
      try {
        return { items: await fn() }
      } catch (err) {
        return { error: `${name}: ${errorText(err)}` }
      }
    })
  )
  set(accountId, {
    loading: false,
    loaded: true,
    items: results.flatMap((r) => ('items' in r ? (r.items ?? []) : [])),
    errors: results.flatMap((r) => ('error' in r && r.error ? [r.error] : []))
  })
}

const drop = (accountId: string, key: string): void => {
  const now = useFollowUp.getState().accounts[accountId]
  if (now) set(accountId, { items: now.items.filter((i) => i.key !== key) })
}

/** Done with it: the mail unstarred or back from snooze, the reminder gone, the task or action item ticked */
export async function followUpDone(accountId: string, item: FollowEntry): Promise<void> {
  drop(accountId, item.key)
  try {
    switch (item.source) {
      case 'mail-starred':
        await setStarred(accountId, [item.mail], false)
        break
      case 'mail-snoozed':
        await unsnoozeMessages(accountId, [item.mail])
        break
      case 'reminder':
        await removeReminder(accountId, item.reminder.roomToken, item.reminder.messageId)
        break
      case 'task':
        await setTaskDone(accountId, item.task, true)
        break
      case 'invitation':
        openEvent(accountId, item.event)
        showCalendar(accountId, true)
        return
      case 'action': {
        const note = await notes(accountId).get(item.noteId)
        await notes(accountId).update(
          item.noteId,
          { content: tickActionItem(note.content ?? '', item.text) },
          note.etag
        )
        break
      }
    }
  } catch (err) {
    showToast(t('notices:followup.doneFailed', { error: errorText(err) }), 'error')
    void loadFollowUp(accountId)
  }
}

/**
 * Later: the mail snoozed (or snoozed again), the reminder moved, the task given that day; an action item
 * or a starred mail becomes a Follow up task for that day.
 */
export async function followUpLater(accountId: string, item: FollowEntry, at: number): Promise<void> {
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  try {
    switch (item.source) {
      case 'mail-starred':
      case 'mail-snoozed':
        await snoozeMessages(accountId, [item.mail], at)
        break
      case 'reminder':
        await talk(accountId).setReminder(
          item.reminder.roomToken,
          item.reminder.messageId,
          Math.floor(at / 1000)
        )
        break
      case 'task':
        await setTaskDue(accountId, item.task, day.getTime())
        break
      case 'invitation':
        return
      case 'action':
        await addFollowUpTask(accountId, { title: item.title, description: item.sub, dueDay: day.getTime() })
        break
    }
  } catch (err) {
    showToast(t('notices:followup.moveFailed', { error: errorText(err) }), 'error')
  }
  void loadFollowUp(accountId)
}

/** Opens it where it is */
export async function openFollowUp(accountId: string, item: FollowEntry): Promise<void> {
  switch (item.source) {
    case 'mail-starred':
    case 'mail-snoozed':
      await openMailMessage(accountId, item.mail, item.mail.from[0]?.email ?? '')
      return
    case 'reminder':
      await jumpToMessage(accountId, item.reminder.roomToken, item.reminder.messageId)
      return
    case 'invitation':
      showCalendar(accountId, true)
      openEvent(accountId, item.event)
      return
    case 'action':
      showView(accountId, 'notes')
      await openNote(accountId, item.noteId)
      return
    case 'task':
      await openTaskSource(accountId, item.task)
  }
}

/** A task's link: a chat message (opened in Hubbub), a mail (found by its subject), or a web page */
async function openTaskSource(accountId: string, task: Task): Promise<void> {
  const url = task.url ?? ''
  const talkLink = /\/call\/([a-z0-9]+)#message_(\d+)/i.exec(url)
  if (talkLink) return jumpToMessage(accountId, talkLink[1], Number(talkLink[2]))
  if (url.startsWith('mid:')) {
    showMail(accountId)
    await searchMail(accountId, `subject:"${task.title.replace(/^Mail: /, '').replace(/"/g, '')}"`)
    return
  }
  if (/^https?:\/\//.test(url)) await window.hubbub.app.openExternal(url)
}

/** A task in the list "Follow up" (made on first use) */
export async function addFollowUpTask(
  accountId: string,
  draft: { title: string; description?: string; url?: string; dueDay?: number }
): Promise<boolean> {
  try {
    const list = await followUpList(accountId, true)
    if (!list) throw new Error(t('notices:followup.listFailed'))
    const ok = await addTask(accountId, draft, list.href)
    if (ok) void loadFollowUp(accountId)
    return ok
  } catch (err) {
    showToast(t('notices:followup.addFailed', { error: errorText(err) }), 'error')
    return false
  }
}

const dayOf = (at: number): number => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** "Follow up on this" for a chat message: a Follow up task for that day, linking back to it */
export function followUpOnMessage(
  accountId: string,
  token: string,
  msg: ChatMessage,
  at: number
): Promise<boolean> {
  const text = toPlainText(msg)
  const first = text.split('\n').find((l) => l.trim()) ?? t('notices:followup.message')
  const room = useApp.getState().accounts[accountId]?.rooms[token]?.displayName
  return addFollowUpTask(accountId, {
    title: first.length > 80 ? `${first.slice(0, 77)}…` : first,
    description: `${room ? t('notices:followup.saidIn', { name: msg.actorDisplayName, room }) : t('notices:followup.said', { name: msg.actorDisplayName })}\n${text}`,
    url: messageLink(accountId, token, msg.id),
    dueDay: dayOf(at)
  })
}

/** "Follow up on this" for a mail: a Follow up task for that day, naming the mail (its Message-ID as mid:) */
export function followUpOnMail(accountId: string, m: MailSummary, at: number): Promise<boolean> {
  const from = m.from[0]?.name || m.from[0]?.email || ''
  return addFollowUpTask(accountId, {
    title: `Mail: ${m.subject || '(no subject)'}`,
    description: t('notices:followup.mailFrom', {
      name: from,
      when: new Date(m.date).toLocaleString(dateLocale())
    }),
    ...(m.messageId ? { url: `mid:${encodeURIComponent(m.messageId.replace(/^<|>$/g, ''))}` } : {}),
    dueDay: dayOf(at)
  })
}

let started = false

/** Keeps the list (and the sidebar's count) up to date for the server shown, every ten minutes */
export function startFollowUp(): void {
  if (started) return
  started = true
  const tick = (): void => {
    const s = useApp.getState()
    const id = s.activeAccountId
    if (!id || !featureOn('followup') || s.accounts[id]?.status !== 'online') return
    const st = useFollowUp.getState().accounts[id]
    if (st?.loading) return
    void loadFollowUp(id)
  }
  setInterval(tick, 10 * 60_000)
  setTimeout(tick, 15_000)
  let last: string | null = null
  useApp.subscribe((s) => {
    if (
      s.activeAccountId !== last &&
      s.activeAccountId &&
      s.accounts[s.activeAccountId]?.status === 'online'
    ) {
      last = s.activeAccountId
      if (!useFollowUp.getState().accounts[last]?.loaded) setTimeout(tick, 2000)
    }
  })
}
