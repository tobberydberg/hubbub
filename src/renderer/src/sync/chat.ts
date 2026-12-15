import type { ChatMessage } from '@shared/talk-types'
import { talk, TalkError } from '@renderer/api/talk'
import { isDisplayable, isFullMessage, isThreadReply, UPDATE_SYSTEM_MESSAGES } from '@renderer/lib/messages'
import { chatKey, emptyChat, setApp, useApp } from '@renderer/store/app'

const PAGE_SIZE = 100

/**
 * Merges messages from the server into a chat, applying edits/deletions/reactions carried by system messages.
 * `live`: they're new (sent, or polled for): a reply to a thread whose root is here already counts on it. Read
 * from the history they don't: the server's count on the root has them already.
 */
export function applyMessages(key: string, msgs: ChatMessage[], live = false): number[] {
  const added: number[] = []
  setApp((s) => {
    const chat = (s.chats[key] ??= emptyChat())
    /** Roots as the server gave them in this batch, with its count */
    const given = new Set<number>()
    for (const m of msgs) {
      if (m.id > chat.newestId) chat.newestId = m.id

      if (m.systemMessage && UPDATE_SYSTEM_MESSAGES.has(m.systemMessage)) {
        if (isFullMessage(m.parent)) {
          const existing = chat.byId[m.parent.id]
          if (existing) chat.byId[m.parent.id] = { ...m.parent, parent: existing.parent }
        }
        continue
      }
      if (!isDisplayable(m)) continue

      const isNew = !chat.byId[m.id]
      chat.byId[m.id] = m
      given.add(m.id)
      if (isNew) {
        added.push(m.id)
        if (live && isThreadReply(m) && m.threadId && !given.has(m.threadId)) {
          const root = chat.byId[m.threadId]
          if (root && m.id > root.id) root.threadReplies = (root.threadReplies ?? 0) + 1
        }
      }
      if (m.referenceId && chat.pending.length) {
        chat.pending = chat.pending.filter((p) => p.referenceId !== m.referenceId)
      }
    }
    if (added.length) {
      const ids = new Set(chat.ids)
      for (const id of added) ids.add(id)
      chat.ids = [...ids].sort((a, b) => a - b)
    }
  })
  return added
}

/**
 * Loads the newest messages of a conversation. When that fails the chat stays not loaded (with the
 * error to show): "loaded" with nothing in it would have everything that follows ask the server for
 * what is new since message 0, which is the whole history from its start. `again` is a further try,
 * which leaves the error showing while it runs.
 */
export async function loadInitial(
  accountId: string,
  token: string,
  limit = PAGE_SIZE,
  again = false
): Promise<void> {
  const key = chatKey(accountId, token)
  const room = useApp.getState().accounts[accountId]?.rooms[token]
  setApp((s) => {
    const chat = (s.chats[key] ??= emptyChat())
    if (!again) chat.error = undefined
    chat.unreadFromId = room && room.unreadMessages > 0 ? room.lastReadMessage : null
  })
  try {
    const page = await talk(accountId).messages(token, { lookIntoFuture: false, limit })
    applyMessages(key, page.messages)
    setApp((s) => {
      const chat = (s.chats[key] ??= emptyChat())
      chat.loaded = true
      chat.error = undefined
      chat.oldestCursor = page.lastGiven
      chat.hasMoreOlder = !page.notModified && page.messages.length >= limit
    })
  } catch (err) {
    setApp((s) => {
      const chat = s.chats[key]
      if (chat && !chat.loaded) chat.error = err instanceof Error ? err.message : String(err)
    })
  }
}

const RETRY_FIRST = 2000
const RETRY_MAX = 30_000

/**
 * Loads a conversation that is about to be polled, trying again ever more slowly until it worked.
 * Resolves with whether it is loaded; false when `wanted` says nobody waits for it any more, or the
 * conversation is gone.
 */
export async function loadForPolling(
  accountId: string,
  token: string,
  wanted: () => boolean
): Promise<boolean> {
  const key = chatKey(accountId, token)
  const loaded = (): boolean => !!useApp.getState().chats[key]?.loaded
  let wait = RETRY_FIRST
  for (let attempt = 0; !loaded(); attempt++) {
    await loadInitial(accountId, token, PAGE_SIZE, attempt > 0)
    if (loaded()) break
    if (!wanted() || !useApp.getState().accounts[accountId]?.rooms[token]) return false
    await new Promise((r) => setTimeout(r, wait))
    if (!wanted()) return false
    wait = Math.min(wait * 2, RETRY_MAX)
  }
  return true
}

export async function loadOlder(accountId: string, token: string): Promise<void> {
  const key = chatKey(accountId, token)
  const chat = useApp.getState().chats[key]
  if (!chat || chat.loadingOlder || !chat.hasMoreOlder || !chat.oldestCursor) return
  setApp((s) => {
    s.chats[key].loadingOlder = true
  })
  try {
    const page = await talk(accountId).messages(token, {
      lookIntoFuture: false,
      lastKnownMessageId: chat.oldestCursor,
      limit: PAGE_SIZE
    })
    applyMessages(key, page.messages)
    setApp((s) => {
      const c = s.chats[key]
      c.oldestCursor = page.lastGiven ?? c.oldestCursor
      c.hasMoreOlder = !page.notModified && page.messages.length >= PAGE_SIZE
    })
  } catch {
    // Keep hasMoreOlder so the user can retry by scrolling again
  } finally {
    setApp((s) => {
      s.chats[key].loadingOlder = false
    })
  }
}

export async function loadThread(accountId: string, token: string, threadId: number): Promise<void> {
  const key = chatKey(accountId, token)
  const api = talk(accountId)
  try {
    if (!useApp.getState().chats[key]?.byId[threadId]) {
      const ctx = await api.context(token, threadId, 1)
      applyMessages(
        key,
        ctx.filter((m) => m.id === threadId)
      )
    }
    const page = await api.messages(token, { lookIntoFuture: false, threadId, limit: 200 })
    applyMessages(key, page.messages)
    setApp((s) => {
      ;(s.chats[key] ??= emptyChat()).loadedThreads[threadId] = true
    })
  } catch (err) {
    console.warn('Failed to load thread', err)
  }
}

/** Read receipts: the last message everyone has read only moves forward. */
function setLastCommonRead(accountId: string, token: string, id: number): void {
  const room = useApp.getState().accounts[accountId]?.rooms[token]
  if (!room || (room.lastCommonReadMessage ?? 0) >= id) return
  setApp((s) => {
    const r = s.accounts[accountId]?.rooms[token]
    if (r) r.lastCommonReadMessage = id
  })
}

/** Fetches everything newer than what is loaded, without waiting for new messages; false when that failed */
export async function catchUp(accountId: string, token: string): Promise<boolean> {
  const key = chatKey(accountId, token)
  const api = talk(accountId)
  // Nothing loaded: "newer than nothing" is the history from its start, so load the newest instead
  if (!useApp.getState().chats[key]?.loaded) {
    await loadInitial(accountId, token)
    return !!useApp.getState().chats[key]?.loaded
  }
  try {
    for (let round = 0; round < 10; round++) {
      const since = useApp.getState().chats[key]?.newestId ?? 0
      const page = await api.messages(token, {
        lookIntoFuture: true,
        lastKnownMessageId: since,
        timeout: 0,
        limit: PAGE_SIZE
      })
      if (page.notModified || !page.messages.length) return true
      applyMessages(key, page.messages, true)
      if (page.messages.length < PAGE_SIZE) return true
    }
    return true
  } catch (err) {
    console.warn(`Failed to catch up ${token}`, err)
    return false
  }
}

/** Long-polls a conversation (or a single thread) for new messages. */
export class ChatPoller {
  private stopped = false
  private readonly requestId = `poll-${Math.random().toString(36).slice(2)}`

  constructor(
    readonly accountId: string,
    readonly token: string,
    readonly threadId: number | undefined,
    private readonly onNewMessages: (ids: number[]) => void
  ) {}

  async run(): Promise<void> {
    const key = chatKey(this.accountId, this.token)
    const chat = useApp.getState().chats[key]
    // A conversation is only followed from where its loaded messages end, never from message 0 on
    if (!this.threadId && !chat?.loaded) return
    let since = chat?.newestId ?? 0
    let backoff = 1000
    const api = talk(this.accountId)

    while (!this.stopped) {
      try {
        const page = await api.messages(this.token, {
          lookIntoFuture: true,
          lastKnownMessageId: since,
          threadId: this.threadId,
          timeout: 30,
          requestId: this.requestId
        })
        if (this.stopped) break
        if (page.lastCommonRead) setLastCommonRead(this.accountId, this.token, page.lastCommonRead)
        if (!page.notModified && page.messages.length) {
          const added = applyMessages(key, page.messages, true)
          since = Math.max(since, page.lastGiven ?? 0, ...page.messages.map((m) => m.id))
          if (added.length) this.onNewMessages(added)
        }
        backoff = 1000
      } catch (err) {
        if (this.stopped) break
        if (err instanceof TalkError && (err.status === 404 || err.status === 403)) {
          console.warn(`Stopped polling ${this.token}: HTTP ${err.status}`)
          break
        }
        await new Promise((r) => setTimeout(r, backoff))
        backoff = Math.min(backoff * 2, 30_000)
      }
    }
  }

  start(): this {
    void this.run()
    return this
  }

  stop(): void {
    this.stopped = true
    void window.hubbub.abortRequest(this.requestId)
  }
}
