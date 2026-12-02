import { create } from 'zustand'
import { RoomType, type ChatMessage, type Room } from '@shared/talk-types'
import { talk, TalkError } from '@renderer/api/talk'
import { callsFrom, type CallEntry } from '@renderer/lib/call-log'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'

// The call log: the calls in your conversations (made, taken, missed), read from their call messages.
// Read once for the last 90 days, kept on this computer, and after that only what's new in a conversation
// is read: when the Calls view opens, and when a call ends anywhere.

const KEY = 'hubbub-call-log'
const DAYS = 90
const PAGE = 200
const PAGES = 3

interface RoomLog {
  /** The newest message read */
  newest: number
  calls: CallEntry[]
  /** Call messages after the last ended call (one under way), read again with what follows */
  tail: ChatMessage[]
}

type Stored = Record<string, Record<string, RoomLog>>

function readStored(): Stored {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Stored
  } catch {
    return {}
  }
}

function writeStored(all: Stored): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Read again next time
  }
}

export const useCallLog = create<{
  accounts: Record<string, { calls: CallEntry[]; loading: boolean; error?: string }>
}>()(() => ({ accounts: {} }))

const set = (
  accountId: string,
  patch: Partial<{ calls: CallEntry[]; loading: boolean; error?: string }>
): void =>
  useCallLog.setState((s) => ({
    accounts: {
      ...s.accounts,
      [accountId]: { ...(s.accounts[accountId] ?? { calls: [], loading: false }), ...patch }
    }
  }))

/** Conversations calls can be in: not the changelog or your notes */
const callable = (r: Room): boolean => r.type !== RoomType.NoteToSelf && r.type !== RoomType.Changelog

const lastId = (r: Room): number => (Array.isArray(r.lastMessage) ? 0 : (r.lastMessage?.id ?? 0))

const isCall = (m: ChatMessage): boolean => /^call_/.test(m.systemMessage ?? '')

/** The messages Hubbub keeps for the log: only call messages, and only what reading them needs */
const slim = (m: ChatMessage): ChatMessage =>
  ({
    id: m.id,
    token: m.token,
    actorType: m.actorType,
    actorId: m.actorId,
    actorDisplayName: m.actorDisplayName,
    timestamp: m.timestamp,
    message: m.message,
    messageParameters: m.messageParameters,
    systemMessage: m.systemMessage,
    messageType: m.messageType
  }) as ChatMessage

async function readRoom(
  accountId: string,
  room: Room,
  log: RoomLog | undefined,
  selfId: string
): Promise<RoomLog> {
  const api = talk(accountId)
  const found: ChatMessage[] = []
  let newest = log?.newest ?? 0
  if (log) {
    // What's new since it was read
    for (let page = 0; page < 10; page++) {
      const res = await api.messages(room.token, {
        lookIntoFuture: true,
        lastKnownMessageId: newest,
        limit: PAGE,
        timeout: 0
      })
      if (res.notModified || !res.messages.length) break
      found.push(...res.messages.filter(isCall))
      newest = Math.max(newest, ...res.messages.map((m) => m.id))
      if (res.messages.length < PAGE) break
    }
  } else {
    // The last 90 days (at most a few pages)
    const since = Date.now() / 1000 - DAYS * 86_400
    let before: number | undefined
    for (let page = 0; page < PAGES; page++) {
      const res = await api.messages(room.token, {
        lookIntoFuture: false,
        lastKnownMessageId: before,
        limit: PAGE
      })
      if (!res.messages.length) break
      found.push(...res.messages.filter(isCall))
      newest = Math.max(newest, ...res.messages.map((m) => m.id))
      before = Math.min(...res.messages.map((m) => m.id))
      if (res.messages.length < PAGE || Math.min(...res.messages.map((m) => m.timestamp)) < since) break
    }
  }
  const counterpart =
    room.type === RoomType.OneToOne || room.type === RoomType.OneToOneFormer
      ? { id: room.name, name: room.displayName }
      : undefined
  const messages = [...(log?.tail ?? []), ...found.map(slim)]
  const calls = callsFrom(messages, room.token, selfId, counterpart)
  // A call under way: its messages so far, to read with what follows
  const lastEnd = Math.max(
    0,
    ...messages
      .filter((m) => /^call_(ended|ended_everyone|missed|tried)$/.test(m.systemMessage ?? ''))
      .map((m) => m.id)
  )
  const tail = messages.filter((m) => m.id > lastEnd)
  const known = new Set(calls.map((c) => c.id))
  return {
    newest: Math.max(newest, lastId(room)),
    calls: [...(log?.calls ?? []).filter((c) => !known.has(c.id)), ...calls],
    tail
  }
}

const running = new Map<string, Promise<void>>()

/** Reads what's new (everything, the first time); a read under way is waited for */
export function loadCallLog(accountId: string): Promise<void> {
  let r = running.get(accountId)
  if (!r) {
    r = read(accountId).finally(() => running.delete(accountId))
    running.set(accountId, r)
  }
  return r
}

async function read(accountId: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  const selfId = a?.user?.id ?? a?.info.userId
  // Not before the conversations are known: else every call would look like one in a conversation left
  if (!a || !selfId || !a.roomsLoaded) return
  set(accountId, { loading: true, error: undefined })
  const stored = readStored()
  const mine = { ...(stored[accountId] ?? {}) }
  const since = Date.now() / 1000 - DAYS * 86_400
  const rooms = Object.values(a.rooms).filter(callable)
  const todo = rooms.filter((r) => {
    const log = mine[r.token]
    if (log) return lastId(r) > log.newest
    return r.lastActivity >= since
  })
  const failed: string[] = []
  // A few at a time
  const queue = [...todo]
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        try {
          mine[r.token] = await readRoom(accountId, r, mine[r.token], selfId)
        } catch (err) {
          // A conversation whose messages Talk doesn't show you (a lobby, …): nothing to read in it now
          if (err instanceof TalkError && [403, 404, 412].includes(err.status)) continue
          failed.push(r.displayName)
        }
      }
    })
  )
  // Conversations you've left: their calls go too
  for (const token of Object.keys(mine)) if (!a.rooms[token]) delete mine[token]
  writeStored({ ...stored, [accountId]: mine })
  set(accountId, {
    loading: false,
    calls: Object.values(mine)
      .flatMap((l) => l.calls)
      .sort((x, y) => y.startedAt - x.startedAt),
    error: failed.length
      ? `${failed.length} ${failed.length === 1 ? 'conversation' : 'conversations'} couldn’t be read`
      : undefined
  })
}

/** The log as kept (before it's read again) */
export function showStoredCallLog(accountId: string): void {
  const mine = readStored()[accountId]
  if (!mine || useCallLog.getState().accounts[accountId]?.calls.length) return
  set(accountId, {
    calls: Object.values(mine)
      .flatMap((l) => l.calls)
      .sort((x, y) => y.startedAt - x.startedAt)
  })
}

/** Missed calls since the Calls view was last looked at */
export function useMissedCalls(accountId: string): number {
  const calls = useCallLog((s) => s.accounts[accountId]?.calls)
  const seen = usePrefs((s) => s.callsSeen[accountId] ?? 0)
  return (calls ?? []).filter((c) => c.direction === 'missed' && c.startedAt > seen).length
}

export function markCallsSeen(accountId: string): void {
  const prefs = usePrefs.getState()
  prefs.set({ callsSeen: { ...prefs.callsSeen, [accountId]: Math.floor(Date.now() / 1000) } })
}

/** A call ending in a conversation reads what's new there, so missed calls show without opening Calls */
export function startCallLog(): void {
  for (const id of useApp.getState().accountOrder) showStoredCallLog(id)
  useApp.subscribe((s, prev) => {
    for (const [id, a] of Object.entries(s.accounts)) {
      if (a.rooms === prev.accounts[id]?.rooms || !a.roomsLoaded) continue
      if (!prev.accounts[id]?.roomsLoaded) {
        showStoredCallLog(id)
        // Calls while Hubbub was closed: only conversations with something new are read (once the log
        // exists; the first full read waits for the Calls view)
        if (readStored()[id] && usePrefs.getState().features.calls !== false) void loadCallLog(id)
        continue
      }
      const ended = Object.values(a.rooms).some((r) => {
        const last = Array.isArray(r.lastMessage) ? undefined : r.lastMessage
        const before = prev.accounts[id]?.rooms[r.token]?.lastMessage
        return (
          last &&
          /^call_(ended|ended_everyone|missed|tried)$/.test(last.systemMessage ?? '') &&
          (Array.isArray(before) || before?.id !== last.id)
        )
      })
      if (ended && usePrefs.getState().features.calls !== false) void loadCallLog(id)
    }
  })
}
