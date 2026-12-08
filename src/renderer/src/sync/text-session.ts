import { t } from '@renderer/i18n'
import { create } from 'zustand'
import * as Y from 'yjs'
import { Awareness, removeAwarenessStates } from 'y-protocols/awareness'
import type { OcsResponse } from '@shared/ipc'
import { notes, titleOf } from '@renderer/api/notes'
import { isConnectionError } from '@renderer/lib/connection'
import { RetryLater, statusVerdict } from '@renderer/lib/replay-status'
import { unsupportedMarkdown } from '@renderer/lib/collab/markdown'
import {
  applyMarkdown,
  awarenessMessage,
  decode,
  docMarkdown,
  encode,
  initialState,
  queryMessage,
  readMessage,
  unknownParts,
  updateMessage
} from '@renderer/lib/collab/ydoc'
import { mergeText } from '@renderer/lib/text-merge'
import { showToast } from '@renderer/store/app'
import {
  cacheGet,
  cachePut,
  editQueue,
  pendingFor,
  queueChange,
  registerReplay,
  serverReachable
} from './offline'

// A note written together, live, through Nextcloud Text's own collaboration (the same sessions, steps and
// saves its editor in the browser uses), so Hubbub and Text's editors anywhere write in one document and
// see each other's cursors. A session opens the note's document (as saved, plus the changes since), sends
// what's written here a moment after (Yjs updates) and reads what others write every so often, and saves
// the note as Markdown in its file now and then and when it's closed.
//
// The document is kept on this computer as it's written: offline, writing goes on there, and when the
// server is back the changes are sent and merge with what others wrote meanwhile (Yjs merges them). When
// the server's document started over meanwhile (the file was changed outside Text), what was written is
// merged line by line with the file instead, or kept as a copy when the same lines changed.

/** What a session is doing, for the editor */
export type CollabStatus =
  /** Being opened */
  | 'opening'
  | 'live'
  /** Kept on this computer, sent when the server can be reached */
  | 'offline'
  /** The note has parts only Text's own editor knows: written there (see `reason`) */
  | 'fallback'
  /** The server has no Text: written with the plain editor */
  | 'none'
  | 'error'

export interface CollabPerson {
  session: number
  name: string
  color: string
  userId?: string
}

export interface CollabView {
  status: CollabStatus
  readOnly: boolean
  /** Others writing in it now */
  others: CollabPerson[]
  /** All written here is on the server, and saved in the file */
  sent: boolean
  saved: boolean
  /** Why Text's own editor is used, or what went wrong */
  reason?: string
}

interface Connection {
  documentId: string
  sessionId: number
  sessionToken: string
  baseVersionEtag: string
}

interface Step {
  data: string[]
  version: number
  sessionId: number
}

interface ServerSession {
  id: number
  userId?: string | null
  guestName?: string | null
  displayName?: string | null
  color: string
  lastContact: number
  lastAwarenessMessage?: string
}

/** The document as kept on this computer */
interface Kept {
  documentId: string
  baseVersionEtag: string
  /** The whole document (a Yjs update) */
  state: string
  /** The note as the server had it, to merge with by lines when the server's document started over */
  markdown: string
  /** Written here and not sent yet */
  changed: boolean
}

const BUCKET = 'notes'
const keptKey = (fileId: number): string => `collab/${fileId}`
/** Changes that came from the server (others', or ours read back) */
const SERVER = 'server'
const LOCAL = 'local'

const TEXT = '/index.php/apps/text'

/** What the editor can't show (unsupportedMarkdown's words), said whole for "This note has …" */
const CANT_SHOW = {
  'front matter': 'frontMatter',
  details: 'details',
  math: 'math',
  'a footnote': 'footnote',
  'a wiki link': 'wikiLink',
  'a reference link': 'referenceLink',
  'a link preview or mention': 'previewOrMention'
} as const

const cantShow = (missing: string): string => {
  const key = CANT_SHOW[missing as keyof typeof CANT_SHOW]
  return key
    ? t(`notices:textSession.cantShow.${key}`)
    : t('notices:textSession.cantShowOther', { what: missing })
}

/** The Markdown of the documents open, by account and file, as written (for titles, copying, follow-ups) */
export const useLiveNotes = create<Record<string, string>>(() => ({}))
export const liveKey = (accountId: string, fileId: number): string => `${accountId}:${fileId}`

const open = new Map<string, TextSession>()

/**
 * How long to wait before sending again after the server answered a push with an error `failures` times
 * in a row: 1 s, 2 s, 4 s, … up to half a minute (not five times a second for as long as it lasts)
 */
export const pushRetryWait = (failures: number): number =>
  Math.min(30_000, 1000 * 2 ** Math.max(0, Math.min(failures, 10) - 1))

/** The session open for a file, if any */
export const liveSession = (accountId: string, fileId: number): TextSession | undefined =>
  open.get(liveKey(accountId, fileId))

export interface SessionOptions {
  /** For the changes waiting while offline: "Wrote in “Weekly sync”" */
  label?: () => string
  /** What was written here when the same lines changed elsewhere: kept somewhere (a note of its own) */
  keepCopy?: (markdown: string) => Promise<void> | void
  /** Without an editor (sending what was written offline): no awareness, nothing shown */
  headless?: boolean
  /** Offline, and the document isn't kept on this computer yet: the note's Markdown as kept, to start from */
  seed?: () => Promise<string | null>
}

export class TextSession {
  doc = new Y.Doc()
  awareness = new Awareness(this.doc)
  view: CollabView = { status: 'opening', readOnly: false, others: [], sent: true, saved: true }
  /** What the server has, as far as known */
  private remote = new Y.Doc()
  private conn: Connection | null = null
  private version = 0
  /** Changes written here, and how many of them the server has */
  private written = 0
  private pushedUpTo = 0
  private awarenessChanged = false
  private keptLineage: { documentId: string; baseVersionEtag: string } | null = null
  /** The note as last saved (or read), to merge with a change made to the file outside Text */
  private savedMarkdown: string | null = null
  private pushing: Promise<void> | null = null
  /** Pushes the server answered with an error, in a row */
  private pushFailures = 0
  private polling: ReturnType<typeof setTimeout> | undefined
  private pushTimer: ReturnType<typeof setTimeout> | undefined
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private keepTimer: ReturnType<typeof setTimeout> | undefined
  private textTimer: ReturnType<typeof setTimeout> | undefined
  private retry: ReturnType<typeof setTimeout> | undefined
  private lastSave = 0
  private reopened = 0
  private unsaved = false
  private interval = 1000
  private closed = false
  /** The server's answer (HTTP status) when the note couldn't be opened */
  openStatus: number | undefined
  private listeners = new Set<() => void>()
  private stopDoc: () => void = () => undefined

  constructor(
    readonly accountId: string,
    readonly fileId: number,
    private readonly options: SessionOptions = {}
  ) {
    this.watch()
    if (!options.headless) open.set(liveKey(accountId, fileId), this)
  }

  /** Called when the view or the document (after it started over) changes */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private show(change: Partial<CollabView>, always = false): void {
    const next = { ...this.view, ...change }
    if (!always && (Object.keys(change) as (keyof CollabView)[]).every((k) => this.view[k] === next[k]))
      return
    this.view = next
    for (const fn of this.listeners) fn()
  }

  /** Follows the document and the awareness: what's written here is sent, kept and saved */
  private watch(): void {
    const doc = this.doc
    const awareness = this.awareness
    const onUpdate = (_u: Uint8Array, origin: unknown): void => {
      this.liveText()
      if (origin === SERVER) return
      this.written++
      this.unsaved = true
      this.show({ sent: false, saved: false })
      this.keepSoon()
      if (this.view.status === 'live') this.pushSoon(150)
      else if (this.view.status === 'offline') void this.waitForServer()
    }
    const onAwareness = (_c: unknown, origin: unknown): void => {
      if (origin !== LOCAL) return
      this.awarenessChanged = true
      if (this.view.status === 'live') this.pushSoon(300)
    }
    doc.on('update', onUpdate)
    awareness.on('update', onAwareness)
    this.stopDoc = () => {
      doc.off('update', onUpdate)
      awareness.off('update', onAwareness)
    }
  }

  /** The Markdown of the document, a moment after it changes */
  private liveText(): void {
    if (this.options.headless) return
    clearTimeout(this.textTimer)
    this.textTimer = setTimeout(() => {
      if (this.view.status === 'fallback' || this.closed) return
      const key = liveKey(this.accountId, this.fileId)
      useLiveNotes.setState({ [key]: docMarkdown(this.doc) })
    }, 300)
  }

  /** Opens the note: as kept on this computer at once, then with the server */
  async start(): Promise<void> {
    const kept = await cacheGet<Kept>(this.accountId, BUCKET, keptKey(this.fileId))
    if (kept?.state && !this.closed) {
      const state = decode(kept.state)
      if (!unknownParts(state).length) {
        Y.applyUpdate(this.doc, state, SERVER)
        this.keptLineage = { documentId: kept.documentId, baseVersionEtag: kept.baseVersionEtag }
        this.savedMarkdown = kept.markdown
        if (kept.changed) {
          // Written before and not sent: still to send, and to save in the note's file after
          this.written++
          this.unsaved = true
          this.show({ sent: false, saved: false })
        }
      }
    }
    if (this.closed) return
    await this.connect(kept)
  }

  private request(
    method: 'PUT' | 'POST',
    path: string,
    body: Record<string, unknown>
  ): Promise<OcsResponse<Record<string, unknown>>> {
    return window.hubbub
      .ocs<Record<string, unknown>>({ accountId: this.accountId, method, path: `${TEXT}${path}`, body })
      .catch((err: unknown) => ({ ok: false, status: 0, data: null, headers: {}, error: String(err) }))
  }

  private session(extra: Record<string, unknown> = {}): Record<string, unknown> {
    const c = this.conn
    return c
      ? {
          documentId: c.documentId,
          sessionId: c.sessionId,
          sessionToken: c.sessionToken,
          baseVersionEtag: c.baseVersionEtag,
          ...extra
        }
      : extra
  }

  private lostConnection(res: OcsResponse): boolean {
    return res.status === 0 || isConnectionError({ message: res.error, status: res.status })
  }

  /** A session with the server (Text 9's path, then the one before it) */
  private async openSession(): Promise<OcsResponse<Record<string, unknown>> | null> {
    if (!serverReachable(this.accountId)) return null
    let res = await this.request('PUT', `/session/file/${this.fileId}/create`, {})
    // Text before Nextcloud 35 opens files by id on another path
    if (res.status === 404 && !res.data)
      res = await this.request('PUT', `/session/${this.fileId}/create`, { fileId: this.fileId })
    return res
  }

  private async connect(kept?: Kept | null): Promise<void> {
    clearTimeout(this.retry)
    const res = await this.openSession()
    if (this.closed) return
    if (!res || this.lostConnection(res)) return this.goOffline()
    if (!res.ok || !res.data) {
      if ((res.status === 404 || res.status === 405) && !res.data) return this.show({ status: 'none' })
      this.openStatus = res.status
      return this.show({
        status: 'error',
        reason:
          res.status === 404
            ? t('notices:textSession.gone')
            : res.status === 403
              ? t('notices:textSession.mayNotOpen')
              : (res.error ?? t('notices:textSession.openFailedHttp', { status: res.status }))
      })
    }
    const data = res.data as {
      document: { id: string | number; baseVersionEtag: string; lastSavedVersion?: number }
      session: { id: number; token: string; color: string; displayName?: string; userId?: string }
      readOnly?: boolean
      content?: string | null
      documentState?: string | null
    }
    this.conn = {
      documentId: String(data.document.id),
      sessionId: data.session.id,
      sessionToken: data.session.token,
      baseVersionEtag: data.document.baseVersionEtag
    }
    this.version = data.documentState ? (data.document.lastSavedVersion ?? 0) : 0
    if (!this.options.headless)
      this.awareness.setLocalStateField('user', {
        name: data.session.displayName || data.session.userId || 'Hubbub',
        color: data.session.color
      })

    // What the server has: the document as saved, then the steps since
    const serverUpdates: Uint8Array[] = []
    if (data.documentState) serverUpdates.push(decode(data.documentState))
    const synced = await this.request(
      'POST',
      `/session/${this.conn.documentId}/sync`,
      this.session({ version: this.version })
    )
    if (this.closed) return
    if (this.lostConnection(synced)) return this.goOffline()
    const steps = ((synced.data?.steps as Step[] | undefined) ?? []).sort((a, b) => a.version - b.version)
    for (const step of steps) {
      for (const message of step.data) {
        const update = readMessage(message, this.awareness, SERVER)
        if (update) serverUpdates.push(update)
      }
      this.version = Math.max(this.version, step.version)
    }
    const unknown = serverUpdates.flatMap((u) => unknownParts(u))
    if (unknown.length)
      return this.fallback(t('notices:textSession.unknownParts', { parts: [...new Set(unknown)].join(', ') }))
    // No one has written in it yet: its first document is made from the file, as Text makes it
    let first: Uint8Array | null = null
    if (!serverUpdates.length && !data.documentState) {
      const content = data.content ?? ''
      const missing = unsupportedMarkdown(content)
      if (missing) return this.fallback(cantShow(missing))
      first = initialState(content)
    }

    const fresh = new Y.Doc()
    for (const u of serverUpdates) Y.applyUpdate(fresh, u)
    const theirs = (): string => docMarkdown(fresh)
    const sameDocument =
      this.keptLineage?.documentId === this.conn.documentId &&
      this.keptLineage.baseVersionEtag === this.conn.baseVersionEtag
    const local = this.doc.getXmlFragment('default').length > 0
    if (local && !sameDocument) {
      // The server's document started over (or this one was kept from another): written here, merged
      // by lines with the note as it is now, else kept as a copy
      const mine = docMarkdown(this.doc)
      const changed = this.written > this.pushedUpTo
      if (first) Y.applyUpdate(fresh, first)
      const now = theirs()
      const merged = changed ? mergeText(kept?.markdown ?? this.savedMarkdown ?? now, mine, now) : now
      this.replaceDoc(fresh, serverUpdates)
      if (merged === null) await this.options.keepCopy?.(mine)
      else if (merged !== now) applyMarkdown(this.doc, merged, LOCAL)
    } else {
      for (const u of serverUpdates) {
        Y.applyUpdate(this.remote, u, SERVER)
        Y.applyUpdate(this.doc, u, SERVER)
      }
      // Made here: the server gets it with what's written next (as Text's editor does). It's the file's own
      // text, so nothing is to be saved in the file for it: only opening a note never writes it
      if (first) {
        const unsaved = this.unsaved
        Y.applyUpdate(this.doc, first, LOCAL)
        this.unsaved = unsaved
        if (!unsaved) this.show({ saved: true })
      }
    }
    this.keptLineage = { documentId: this.conn.documentId, baseVersionEtag: this.conn.baseVersionEtag }
    this.savedMarkdown ??= data.content ?? theirs()
    this.show({ status: 'live', readOnly: !!data.readOnly, reason: undefined })
    this.people((synced.data?.sessions as ServerSession[] | undefined) ?? [])
    this.awarenessChanged = !this.options.headless
    this.keepSoon()
    this.liveText()
    if (this.doc.store.pendingStructs) await this.recover()
    this.pushSoon(0)
    if (!this.options.headless) this.poll(this.interval)
  }

  /** The document started over: a new one, with what the server has */
  private replaceDoc(fresh: Y.Doc, serverUpdates: Uint8Array[]): void {
    this.stopDoc()
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'replaced')
    const user = this.awareness.getLocalState()?.user
    this.awareness.destroy()
    this.doc.destroy()
    this.doc = fresh
    this.awareness = new Awareness(fresh)
    if (user) this.awareness.setLocalStateField('user', user)
    this.remote = new Y.Doc()
    for (const u of serverUpdates) Y.applyUpdate(this.remote, u, SERVER)
    this.written = this.pushedUpTo = 0
    this.watch()
    this.show({}, true)
  }

  /** Changes that reached here before what they build on: everything since the last save, again */
  private async recover(): Promise<void> {
    if (!this.conn) return
    const res = await this.request(
      'POST',
      `/session/${this.conn.documentId}/push`,
      this.session({ version: this.version, steps: [queryMessage()], awareness: '', recoveryAttempt: 1 })
    )
    if (res.ok && res.data) this.received(res.data)
  }

  /** What the server answered with: the document as saved (on asking), steps since */
  private received(data: Record<string, unknown>): void {
    if (typeof data.documentState === 'string' && data.documentState) this.apply(decode(data.documentState))
    const steps = ((data.steps as Step[] | undefined) ?? []).sort((a, b) => a.version - b.version)
    for (const step of steps) {
      for (const message of step.data) {
        const update = readMessage(message, this.awareness, SERVER)
        if (update && !this.apply(update)) return
      }
      this.version = Math.max(this.version, step.version)
    }
  }

  /** Applies a change from the server, unless it holds what Hubbub's editor doesn't know */
  private apply(update: Uint8Array): boolean {
    const unknown = unknownParts(update)
    if (unknown.length) {
      void this.fallback(t('notices:textSession.unknownParts', { parts: unknown.join(', ') }))
      return false
    }
    Y.applyUpdate(this.remote, update, SERVER)
    Y.applyUpdate(this.doc, update, SERVER)
    return true
  }

  /** Who else writes in it now, and where (their awareness) */
  private people(sessions: ServerSession[]): void {
    const now = Date.now() / 1000
    const others = sessions
      .filter((s) => s.id !== this.conn?.sessionId && s.lastContact > now - 60)
      .map((s) => ({
        session: s.id,
        name: s.displayName || s.guestName || s.userId || t('notices:textSession.guest'),
        color: s.color,
        userId: s.userId ?? undefined
      }))
    for (const s of sessions)
      if (s.id !== this.conn?.sessionId && s.lastContact > now - 30 && s.lastAwarenessMessage)
        try {
          readMessage(s.lastAwarenessMessage, this.awareness, SERVER)
        } catch {
          // Not a message this understands
        }
    const same =
      others.length === this.view.others.length &&
      others.every(
        (o, i) => o.session === this.view.others[i]?.session && o.name === this.view.others[i]?.name
      )
    if (!same) this.show({ others })
  }

  /** Reads what others wrote, more often while others write */
  private poll(after: number): void {
    clearTimeout(this.polling)
    this.polling = setTimeout(() => void this.pollOnce(), after)
  }

  private async pollOnce(): Promise<void> {
    if (this.closed || !this.conn || this.view.status !== 'live') return
    const res = await this.request(
      'POST',
      `/session/${this.conn.documentId}/sync`,
      this.session({ version: this.version })
    )
    if (this.closed || this.view.status !== 'live') return
    if (this.lostConnection(res)) return this.goOffline()
    if (!res.ok || !res.data) return this.lost(res)
    const before = this.version
    this.received(res.data)
    if (typeof res.data.readOnly === 'boolean' && res.data.readOnly !== this.view.readOnly)
      this.show({ readOnly: res.data.readOnly })
    this.people((res.data.sessions as ServerSession[] | undefined) ?? [])
    if (this.view.status !== 'live') return
    const hidden = document.visibilityState === 'hidden'
    this.interval =
      this.version !== before
        ? 400
        : hidden
          ? 15_000
          : this.view.others.length
            ? Math.min(this.interval * 1.5, 3000)
            : 5000
    this.poll(this.interval)
  }

  private pushSoon(ms: number): void {
    clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => void this.push(), ms)
  }

  /** Sends what's written here (what the server doesn't have yet) and where the writer is */
  async push(): Promise<void> {
    while (this.pushing) await this.pushing
    if (!this.conn || this.view.status !== 'live' || this.closed) return
    const hasChanges = this.written > this.pushedUpTo && !this.view.readOnly
    if (!hasChanges && !this.awarenessChanged) return
    const upTo = this.written
    const update = hasChanges ? Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(this.remote)) : null
    const awareness = this.awarenessChanged ? awarenessMessage(this.awareness) : ''
    this.awarenessChanged = false
    this.pushing = (async () => {
      const conn = this.conn as Connection
      const res = await this.request(
        'POST',
        `/session/${conn.documentId}/push`,
        this.session({ version: this.version, steps: update ? [updateMessage(update)] : [], awareness })
      )
      if (this.lostConnection(res)) {
        if (awareness) this.awarenessChanged = true
        return this.goOffline()
      }
      if (!res.ok || !res.data) {
        if (res.status === 403 && /read-only/i.test(res.error ?? '')) return this.show({ readOnly: true })
        this.pushFailures++
        // Where the writer is goes with the next one that gets through
        if (awareness) this.awarenessChanged = true
        return this.lost(res)
      }
      this.pushFailures = 0
      if (update) Y.applyUpdate(this.remote, update, SERVER)
      this.pushedUpTo = Math.max(this.pushedUpTo, upTo)
      this.received(res.data)
      if (this.written <= this.pushedUpTo) {
        this.show({ sent: true })
        // Written offline and now sent: no longer waiting
        const target = `text:${this.fileId}`
        if (pendingFor(this.accountId, target).length)
          void editQueue(this.accountId, (queue) => queue.filter((c) => c.target !== target))
      }
      this.keepSoon()
      if (hasChanges) this.saveSoon()
      // Others see it now: read what they write a little more often
      this.interval = 400
      this.poll(this.interval)
    })()
    try {
      await this.pushing
    } finally {
      this.pushing = null
    }
    // More was written meanwhile: sent next. After an error, later each time it's tried
    if (this.written > this.pushedUpTo || this.awarenessChanged)
      this.pushSoon(this.pushFailures ? pushRetryWait(this.pushFailures) : 200)
  }

  private saveSoon(): void {
    clearTimeout(this.saveTimer)
    // The server takes a save every 10 seconds at most
    const wait = Math.max(2000, this.lastSave + 10_000 - Date.now())
    this.saveTimer = setTimeout(() => void this.save(), wait)
  }

  /** Saves the note as Markdown in its file (and the document with it) */
  async save(manual = false, force = false): Promise<void> {
    clearTimeout(this.saveTimer)
    if (!this.conn || this.view.status !== 'live' || this.view.readOnly) return
    if (!this.unsaved && !force) return
    await this.push()
    if (!this.conn || this.view.status !== 'live') return
    const markdown = docMarkdown(this.doc)
    this.lastSave = Date.now()
    this.unsaved = false
    const res = await this.request(
      'POST',
      `/session/${this.conn.documentId}/save`,
      this.session({
        version: this.version,
        autosaveContent: markdown,
        documentState: encode(Y.encodeStateAsUpdate(this.doc)),
        force,
        manualSave: manual
      })
    )
    if (res.ok) {
      const saved = (res.data?.document as { lastSavedVersion?: number } | undefined)?.lastSavedVersion
      // Not taken yet (the server saves every 10 seconds at most, or a newer version was there)
      if (saved !== undefined && saved < this.version) {
        this.unsaved = true
        return this.saveSoon()
      }
      this.savedMarkdown = markdown
      if (!this.unsaved) this.show({ saved: true })
      return
    }
    this.unsaved = true
    if (this.lostConnection(res)) return this.goOffline()
    // The file was changed outside Text meanwhile: both, merged by lines, or theirs and a copy of this
    const outside = (res.data as { outsideChange?: string } | null)?.outsideChange
    if (res.status === 409 && typeof outside === 'string') {
      const merged = mergeText(this.savedMarkdown ?? outside, markdown, outside)
      if (merged === null) await this.options.keepCopy?.(markdown)
      applyMarkdown(this.doc, merged ?? outside, LOCAL)
      this.savedMarkdown = outside
      return this.save(true, true)
    }
    this.saveSoon()
  }

  /** The server doesn't know this session any more (it expired, or the document started over) */
  private lost(res: OcsResponse): void {
    if (
      res.status === 404 &&
      /not found|no longer/i.test(String((res.data as { message?: string } | null)?.message ?? res.error))
    )
      return this.show({
        status: 'error',
        reason: t('notices:textSession.gone')
      })
    if (res.status === 403 || res.status === 412 || res.status === 404) {
      this.conn = null
      // Opened again, a few times (then given up on: something's wrong with the server)
      if (++this.reopened > 5)
        return this.show({
          status: 'error',
          reason: res.error ?? t('notices:textSession.openFailedHttp', { status: res.status })
        })
      this.show({ status: 'opening' })
      void this.connect()
      return
    }
    this.poll(5000)
  }

  private goOffline(): void {
    clearTimeout(this.polling)
    this.conn = null
    if (!this.options.headless)
      removeAwarenessStates(
        this.awareness,
        [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID),
        SERVER
      )
    this.show({ status: 'offline', others: [] })
    void this.seedOffline()
    void this.waitForServer()
  }

  /**
   * Offline with nothing kept of the document: started from the note's text as kept, to write in (merged
   * by lines with the note when the server is back, as its document is another)
   */
  private async seedOffline(): Promise<void> {
    if (this.options.headless || this.doc.getXmlFragment('default').length || !this.options.seed) return
    const markdown = await this.options.seed().catch(() => null)
    if (markdown === null || this.closed || this.doc.getXmlFragment('default').length) return
    if (unsupportedMarkdown(markdown)) return
    this.savedMarkdown = markdown
    // Kept as a document of no one's on the server (merged by lines when back)
    this.keptLineage = { documentId: '', baseVersionEtag: '' }
    Y.applyUpdate(this.doc, initialState(markdown), SERVER)
    this.show({}, true)
  }

  /** Offline: what's written waits (kept, and listed with the changes waiting); tried again now and then */
  private async waitForServer(): Promise<void> {
    if (this.written > this.pushedUpTo && !this.options.headless)
      await queueChange(
        this.accountId,
        {
          target: `text:${this.fileId}`,
          kind: 'text.sync',
          op: 'update',
          label: this.options.label?.() ?? t('notices:textSession.wroteInNote'),
          data: { fileId: this.fileId }
        },
        (_earlier, later) => later
      )
    if (this.closed || this.options.headless) return
    clearTimeout(this.retry)
    this.retry = setTimeout(() => {
      if (this.closed || this.view.status !== 'offline') return
      if (serverReachable(this.accountId)) void this.connect()
      else void this.waitForServer()
    }, 5000)
  }

  private async fallback(reason: string): Promise<void> {
    clearTimeout(this.polling)
    this.show({ status: 'fallback', reason })
    await this.endSession()
  }

  private keepSoon(): void {
    clearTimeout(this.keepTimer)
    this.keepTimer = setTimeout(() => void this.keep(), 800)
  }

  /** Keeps the document on this computer, with what's not sent yet */
  private async keep(): Promise<void> {
    clearTimeout(this.keepTimer)
    if (!this.keptLineage || this.view.status === 'fallback') return
    const kept: Kept = {
      ...this.keptLineage,
      state: encode(Y.encodeStateAsUpdate(this.doc)),
      markdown: this.remote.getXmlFragment('default').length
        ? docMarkdown(this.remote)
        : (this.savedMarkdown ?? ''),
      changed: this.written > this.pushedUpTo
    }
    await cachePut(this.accountId, BUCKET, keptKey(this.fileId), kept)
  }

  /** Sends what's written, once the session is live (or there's no connection) */
  async whenSent(): Promise<void> {
    await this.push()
  }

  private async endSession(): Promise<void> {
    const conn = this.conn
    this.conn = null
    if (conn)
      await this.request('POST', `/session/${conn.documentId}/close`, {
        documentId: conn.documentId,
        sessionId: conn.sessionId,
        sessionToken: conn.sessionToken
      })
  }

  /** Sends and saves what's written, keeps it, and ends the session (which lets go of the file) */
  async close(): Promise<void> {
    if (this.closed) return
    clearTimeout(this.polling)
    clearTimeout(this.pushTimer)
    clearTimeout(this.retry)
    clearTimeout(this.textTimer)
    if (this.view.status === 'live') {
      await this.push()
      await this.save(true)
    }
    this.closed = true
    clearTimeout(this.saveTimer)
    await this.keep()
    await this.endSession()
    const key = liveKey(this.accountId, this.fileId)
    if (open.get(key) === this) {
      open.delete(key)
      useLiveNotes.setState((s) => {
        const next = { ...s }
        delete next[key]
        return next
      }, true)
    }
    this.stopDoc()
    this.awareness.destroy()
    this.listeners.clear()
  }
}

/** Adds Markdown at the end of a note open in a session (something dropped on it) */
export function appendToLive(accountId: string, fileId: number, markdown: string): boolean {
  const session = liveSession(accountId, fileId)
  if (!session || session.view.status !== 'live' || session.view.readOnly) return false
  applyMarkdown(session.doc, `${docMarkdown(session.doc).trimEnd()}\n\n${markdown}\n`, LOCAL)
  return true
}

/** What you wrote, when the same lines were changed elsewhere: kept as a note of its own */
export async function keepYourVersion(accountId: string, markdown: string, category = ''): Promise<void> {
  try {
    const copy = await notes(accountId).create({
      title: t('notices:notes.yourVersion', { title: titleOf(markdown) }),
      content: markdown,
      category
    })
    showToast(t('notices:textSession.keptAsCopy', { title: copy.title }), 'error')
  } catch {
    showToast(t('notices:textSession.copyFailed'), 'error')
  }
}

// Written offline in a note that isn't open any more: sent when the connection is back

registerReplay('text', async (accountId, change) => {
  const { fileId } = change.data as { fileId: number }
  const live = liveSession(accountId, fileId)
  if (live) {
    if (live.view.status === 'offline') throw new Error('net::ERR_INTERNET_DISCONNECTED')
    await live.whenSent()
    // The open note goes on sending by itself, and takes this off the list once it's through
    if (!live.view.sent && live.view.status === 'live' && !live.view.readOnly)
      throw new RetryLater(t('notices:textSession.notTaken'))
    return 'done'
  }
  const session = new TextSession(accountId, fileId, {
    headless: true,
    keepCopy: (markdown) => keepYourVersion(accountId, markdown)
  })
  try {
    await session.start()
    const status = session.view.status
    if (status === 'offline') throw new Error('net::ERR_INTERNET_DISCONNECTED')
    if (status !== 'live') {
      const reason = session.view.reason ?? t('notices:textSession.openToSendFailed')
      // Not opened for now (the server is busy, or asks to sign in again): kept, and tried again
      if (status === 'error' && session.openStatus && statusVerdict(session.openStatus) === 'retry')
        throw new RetryLater(reason, session.openStatus)
      return { failed: reason }
    }
    if (session.view.readOnly) return { failed: t('notices:textSession.readOnlyNotSent') }
    await session.push()
    // Not taken (the server answered with an error): what was written stays kept, and is sent again
    if (!session.view.sent) throw new RetryLater(t('notices:textSession.notTaken'))
    return 'done'
  } finally {
    if (session.view.status !== 'offline') await session.close()
  }
})

// Leaving Hubbub: what's written is sent and saved, and the sessions end, which lets go of the files (as far
// as there's time; Text ends a session no one hears from after a while)
window.addEventListener('beforeunload', () => {
  for (const session of [...open.values()]) void session.close()
})
