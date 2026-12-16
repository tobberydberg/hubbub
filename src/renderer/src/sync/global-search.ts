import { t } from '@renderer/i18n'
import ICAL from 'ical.js'
import { isAddedMail, type MailSummary } from '@shared/mail'
import type { UnifiedSearchEntry } from '@shared/talk-types'
import { parseQuery } from '@renderer/lib/mail-query'
import { roomTitle } from '@renderer/lib/rooms'
import { searchTarget, type SearchPart, type SearchTarget } from '@renderer/lib/search-parts'
import { showToast, useApp } from '@renderer/store/app'
import { contactKey, updateContacts, contactsOf } from '@renderer/store/contacts'
import { updateFiles } from '@renderer/store/files'
import { jumpToMessage, openRoom, showView } from './actions'
import { loadAddressBooks } from './contact-book'
import { openCalendar } from './deep-link'
import { hasMail, hasTalk } from './features'
import { openPlace as openFilesPlace, reloadFiles } from './file-browser'
import { openInNextcloud } from './files'
import { backendOf, showMail } from './mail'
import { sourceOf } from './mail-invitations'
import { onceHere } from './mail-added'
import { addedShown } from '@renderer/api/mail-added'
import { loadNotes, openNote } from './notes'
import { openMailMessage } from './person'
import { entryUrl, searchIn, searchProviders } from './search'
import { loadTasks, openTask, showTasksPlace, tasksOf, tasksShown } from './tasks'
import type { Task } from '@renderer/lib/tasks'
import { dateLocale } from '@renderer/lib/locale'

// The search at the top of the window: each part it covers is asked at once, and shows its results as
// they come (see components/GlobalSearch.tsx). Everything is asked of the server (or the mail server);
// nothing goes anywhere else.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Results of a part shown, at most */
export const PER_PART = 5

export interface SearchHit {
  key: string
  title: string
  sub?: string
  /** A picture for it (an avatar, a file's preview), by its address on the server */
  thumbnail?: string
  /** A folder in your files (drawn as one) */
  folder?: boolean
  open: () => void
}

/** A part's results: undefined while asked, with an error when it failed */
export interface PartResult {
  hits: SearchHit[]
  error?: string
}

function unifiedHits(accountId: string, provider: string, entries: UnifiedSearchEntry[]): SearchHit[] {
  return entries.map((e, i) => {
    const target = searchTarget(provider, e)
    return {
      key: `${provider}:${e.resourceUrl}:${i}`,
      title: e.title,
      sub: e.subline?.replace(/\s+/g, ' ').trim() || undefined,
      // Message authors' pictures (other apps' thumbnails aren't all pictures)
      thumbnail: provider === 'talk-message' && e.thumbnailUrl ? e.thumbnailUrl : undefined,
      folder: provider === 'files' && e.icon === 'icon-folder',
      open: () => void openTarget(accountId, target, entryUrl(accountId, e))
    }
  })
}

/** Conversations by their name (from those Hubbub has), then messages (Talk's search) */
async function searchMessages(accountId: string, term: string, requestId: string): Promise<SearchHit[]> {
  const a = useApp.getState().accounts[accountId]
  const q = term.toLowerCase()
  const rooms = Object.values(a?.rooms ?? {})
    .filter((r) => roomTitle(r, a?.user?.displayname).toLowerCase().includes(q))
    .sort((x, y) => y.lastActivity - x.lastActivity)
    .slice(0, 3)
    .map((r) => ({
      key: `room:${r.token}`,
      title: roomTitle(r, a?.user?.displayname),
      sub: t('notices:search.conversation'),
      open: () => openRoom(accountId, r.token)
    }))
  const { entries } = await searchIn(accountId, 'talk-message', { term, limit: PER_PART }, requestId)
  return [...rooms, ...unifiedHits(accountId, 'talk-message', entries)]
}

/** Mail from the mail server: its own search, in each account's inbox and Sent */
async function searchImapMail(
  accountId: string,
  term: string,
  only?: (account: string) => boolean
): Promise<SearchHit[]> {
  const backend = backendOf(accountId)
  const query = parseQuery(term)
  const found: MailSummary[] = []
  for (const acc of await backend.accounts()) {
    if (only && !only(acc.id)) continue
    // An added account shown with more servers is searched in one
    if (!onceHere(accountId, acc.id)) continue
    const folders = await backend.folders(acc.id)
    for (const role of ['inbox', 'sent'] as const) {
      const folder = folders.find((f) => f.role === role)
      if (folder) found.push(...(await backend.list(folder, undefined, query)).messages.slice(0, PER_PART))
    }
  }
  return found
    .sort((x, y) => y.date - x.date)
    .slice(0, PER_PART)
    .map((m) => ({
      key: `mail:${m.account}/${m.folder}/${m.id}`,
      title: m.subject || t('notices:followup.noSubject'),
      sub: [m.from[0]?.name || m.from[0]?.email, new Date(m.date).toLocaleDateString(dateLocale())]
        .filter(Boolean)
        .join(' – '),
      open: () => void openMailMessage(accountId, m, m.from[0]?.email ?? '')
    }))
}

/**
 * Searches one part of Hubbub on a server; `requestId` lets abortRequest stop the search on the server
 * (mail from a mail server is searched there to the end, its answer dropped)
 */
export async function searchPart(
  accountId: string,
  part: SearchPart,
  term: string,
  requestId: string
): Promise<PartResult> {
  try {
    if (part === 'messages')
      return { hits: hasTalk(accountId) ? await searchMessages(accountId, term, requestId) : [] }
    if (part === 'mail') {
      if (!(await hasMail(accountId))) return { hits: [] }
      if (sourceOf(accountId) === 'imap') return { hits: await searchImapMail(accountId, term) }
      // Nextcloud's search knows Nextcloud Mail's accounts; the ones added in Hubbub are searched here
      if (addedShown(accountId).length) {
        const [ours, theirs] = await Promise.all([
          providerHits(accountId, part, term, requestId).catch((err: unknown) => ({
            hits: [] as SearchHit[],
            error: errorText(err)
          })),
          searchImapMail(accountId, term, isAddedMail).catch(() => [] as SearchHit[])
        ])
        return { ...ours, hits: [...ours.hits, ...theirs] }
      }
    }
    return await providerHits(accountId, part, term, requestId)
  } catch (err) {
    return { hits: [], error: errorText(err) }
  }
}

/** What Nextcloud's own search finds in a part */
async function providerHits(
  accountId: string,
  provider: SearchPart,
  term: string,
  requestId: string
): Promise<PartResult> {
  // A part whose app the server doesn't have finds nothing
  const providers = await searchProviders(accountId)
  if (!providers.some((p) => p.id === provider)) return { hits: [] }
  const { entries } = await searchIn(accountId, provider, { term, limit: PER_PART }, requestId)
  return { hits: unifiedHits(accountId, provider, entries.slice(0, PER_PART)) }
}

// Opening a result in its part

async function openTarget(accountId: string, target: SearchTarget, url: string): Promise<void> {
  try {
    switch (target.kind) {
      case 'message':
        return await jumpToMessage(accountId, target.token, target.messageId)
      case 'conversation':
        return openRoom(accountId, target.token)
      case 'file':
        return await openFileResult(accountId, target.path, target.folder)
      case 'event':
        return await openEventResult(accountId, target.href, url)
      case 'contact':
        return await openContactResult(accountId, target.uid, target.book, url)
      case 'note':
        showView(accountId, 'notes')
        await loadNotes(accountId)
        return await openNote(accountId, target.id)
      case 'mail':
        return await openMailResult(accountId, target.messageId, url)
      case 'task':
        return await openTaskResult(accountId, target.list, target.uri, url)
      default:
        return openInNextcloud(accountId, url)
    }
  } catch (err) {
    showToast(t('notices:search.openFailed', { error: errorText(err) }), 'error')
  }
}

/** Files: a folder opened, or a file chosen in its folder */
async function openFileResult(accountId: string, path: string, folder?: boolean): Promise<void> {
  showView(accountId, 'files')
  if (folder) return openFilesPlace(accountId, { kind: 'folder', path })
  updateFiles(accountId, (f) => {
    f.place = { kind: 'folder', path: path.slice(0, path.lastIndexOf('/')) || '/' }
    f.entries = null
    f.error = undefined
    f.selected = []
    f.sharing = null
  })
  await reloadFiles(accountId)
  updateFiles(accountId, (f) => void (f.selected = [path]))
}

/** The calendar on the event's day, with the event open */
async function openEventResult(accountId: string, href: string, url: string): Promise<void> {
  let date: string | undefined
  try {
    const res = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
    const event = new ICAL.Component(ICAL.parse(res.body)).getFirstSubcomponent('vevent')
    const start = (event?.getFirstPropertyValue('dtstart') as ICAL.Time | null)?.toJSDate()
    if (start) {
      const pad = (n: number): string => String(n).padStart(2, '0')
      date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
    }
  } catch {
    // Opened on today, as far as it can be found
  }
  await openCalendar(accountId, { kind: 'calendar', date, href }, url)
}

/** Contacts, with the contact open */
async function openContactResult(accountId: string, uid: string, book: string, url: string): Promise<void> {
  showView(accountId, 'contacts')
  if (!contactsOf(accountId).books) await loadAddressBooks(accountId)
  const contact = contactsOf(accountId).contacts.find(
    (c) => c.uid === uid && decodeURIComponent(c.book).replace(/\/+$/, '').endsWith(`/${book}`)
  )
  if (!contact) return openInNextcloud(accountId, url)
  updateContacts(accountId, (c) => {
    c.filter = { kind: 'all' }
    c.open = contactKey(contact)
    c.editing = null
  })
}

/** Tasks, in the task's list with the task open */
async function openTaskResult(accountId: string, list: string, uri: string, url: string): Promise<void> {
  showView(accountId, 'tasks')
  const find = (): Task | undefined => {
    const a = tasksOf(accountId)
    return [...a.tasks, ...a.done].find(
      (t) => t.href.endsWith(`/${list}/${uri}`) || decodeURIComponent(t.href).endsWith(`/${list}/${uri}`)
    )
  }
  if (!find()) {
    tasksShown(accountId, true)
    await loadTasks(accountId)
  }
  const task = find()
  if (!task) return openInNextcloud(accountId, url)
  showTasksPlace(accountId, { kind: 'list', href: task.listHref })
  openTask(accountId, task.href)
}

/** Mail, with the message open: looked for by its Message-ID in the inbox, then the other folders */
async function openMailResult(accountId: string, messageId: string, url: string): Promise<void> {
  showMail(accountId)
  const backend = backendOf(accountId)
  for (const acc of await backend.accounts()) {
    const folders = await backend.folders(acc.id)
    const ordered = [
      ...folders.filter((f) => f.role === 'inbox'),
      ...folders.filter((f) => f.role !== 'inbox')
    ]
    for (const folder of ordered) {
      const [found] = await backend.find(folder, [messageId]).catch(() => [])
      if (found) return openMailMessage(accountId, found, found.from[0]?.email ?? '')
    }
  }
  showToast(t('notices:search.mailNotFound'), 'info', {
    label: t('notices:deepLink.openInNextcloud'),
    run: () => openInNextcloud(accountId, url)
  })
}
