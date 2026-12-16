import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What the user does to messages and conversations: send, edit, delete, react, mark read or unread,
// conversation settings and sending files, against a stand-in for Talk. What can't be sent goes into the
// chat's outbox, which is in chat-outbox.test.ts.

type Mock = ReturnType<typeof vi.fn<(...args: never[]) => unknown>>

const h = vi.hoisted(() => {
  const kept = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  const fn = <T extends (...args: never[]) => unknown>(): ReturnType<typeof vi.fn<T>> => vi.fn<T>()
  return {
    api: {
      send: fn<(token: string, o: Record<string, unknown>) => Promise<unknown>>(),
      messages: fn<(token: string, q: Record<string, unknown>) => Promise<unknown>>(),
      edit: fn<(token: string, id: number, text: string) => Promise<unknown>>(),
      deleteMessage: fn<(token: string, id: number) => Promise<unknown>>(),
      react: fn<(token: string, id: number, emoji: string) => Promise<unknown>>(),
      unreact: fn<(token: string, id: number, emoji: string) => Promise<unknown>>(),
      markRead: fn<(token: string, id: number) => Promise<unknown>>(),
      markUnread: fn<(token: string) => Promise<unknown>>(),
      context: fn<(token: string, id: number, limit: number) => Promise<unknown>>(),
      setArchived: fn<(token: string, on: boolean) => Promise<unknown>>(),
      setFavorite: fn<(token: string, on: boolean) => Promise<unknown>>(),
      setNotificationLevel: fn<(token: string, level: number) => Promise<unknown>>(),
      shareFile:
        fn<(token: string, path: string, ref: string, meta: Record<string, unknown>) => Promise<unknown>>(),
      postAttachment:
        fn<
          (
            token: string,
            path: string,
            name: string,
            ref: string,
            meta: Record<string, unknown>
          ) => Promise<unknown>
        >(),
      attachmentFolder: fn<(token: string, names: string[]) => Promise<{ folder: string }>>()
    },
    sync: { poke: fn<() => Promise<void>>(), refreshRooms: fn<() => Promise<void>>() },
    keepUnreadWhileOpen: fn<(key: string | null) => void>(),
    scheduleMarkRead: fn<() => void>(),
    followAfterReply: fn<(accountId: string, token: string, rootId: number) => void>(),
    upload: fn<(req: Record<string, unknown>) => Promise<Record<string, unknown>>>(),
    mustWait: fn<(accountId: string, token: string) => boolean>(),
    queueMessage: fn<(accountId: string, token: string, m: Record<string, unknown>) => Promise<void>>()
  }
})

vi.mock('@renderer/api/talk', () => ({
  talk: () => h.api,
  TalkError: class TalkError extends Error {}
}))
vi.mock('./engine', () => ({
  addAccountState: () => undefined,
  removeAccountState: () => undefined,
  getSync: () => h.sync,
  keepUnreadWhileOpen: (key: string | null) => h.keepUnreadWhileOpen(key),
  scheduleMarkRead: () => h.scheduleMarkRead()
}))
vi.mock('./threads', () => ({
  followAfterReply: (a: string, t: string, r: number) => h.followAfterReply(a, t, r)
}))
vi.mock('@renderer/calls/call', () => ({
  requestCall: async () => undefined,
  startCall: async () => undefined
}))
vi.mock('@renderer/store/uploads', () => ({
  trackedUpload: (req: Record<string, unknown>) => h.upload(req)
}))
vi.mock('./chat-outbox', () => ({
  mustWait: (a: string, t: string) => h.mustWait(a, t),
  queueMessage: (a: string, t: string, m: Record<string, unknown>) => h.queueMessage(a, t, m),
  forgetChatOutbox: () => undefined
}))

import type { ChatMessage, Room } from '@shared/talk-types'
import { NotificationLevel, RoomType } from '@shared/talk-types'
import { applyMessages } from './chat'
import { chatKey, emptyChat, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  confirmDeleteMessage,
  copyText,
  editMessage,
  jumpToMessage,
  markRoomRead,
  markUnread,
  markUnreadFrom,
  movableCategories,
  moveCategoryTo,
  postFiles,
  showActivity,
  showChatList,
  sidebarCategories,
  startActivityMemory,
  sendMessage,
  setArchived,
  setMuted,
  setNotificationLevel,
  toggleFavorite,
  toggleReaction
} from './actions'

const key = chatKey('acc', 'room1')
const chat = (): ReturnType<typeof useApp.getState>['chats'][string] => useApp.getState().chats[key]
const theRoom = (): Room => useApp.getState().accounts.acc.rooms.room1
const toast = (): ReturnType<typeof useApp.getState>['toast'] => useApp.getState().toast
const message = (id: number, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id,
    token: 'room1',
    actorType: 'users',
    actorId: 'bob',
    actorDisplayName: 'Bob',
    message: `m${id}`,
    messageParameters: [],
    messageType: 'comment',
    systemMessage: '',
    timestamp: id,
    ...extra
  }) as ChatMessage
/** What Talk answers a send with: the message as posted */
const posted = (o: Record<string, unknown>, id: number): ChatMessage =>
  message(id, { actorId: 'alice', message: String(o.message), referenceId: String(o.referenceId) })
const room = (extra: Partial<Room> = {}): Room =>
  ({
    token: 'room1',
    type: RoomType.Group,
    displayName: 'Room 1',
    unreadMessages: 0,
    unreadMention: false,
    lastReadMessage: 12,
    notificationLevel: NotificationLevel.Mention,
    isFavorite: false,
    ...extra
  }) as Room
const deferred = <T>(): { promise: Promise<T>; resolve: (v: T) => void } => {
  let resolve: (v: T) => void = () => undefined
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  vi.useFakeTimers()
  for (const f of [
    ...Object.values(h.api),
    ...Object.values(h.sync),
    h.keepUnreadWhileOpen,
    h.scheduleMarkRead,
    h.followAfterReply,
    h.upload,
    h.mustWait,
    h.queueMessage
  ] as Mock[])
    f.mockReset()
  h.sync.refreshRooms.mockResolvedValue(undefined)
  h.mustWait.mockReturnValue(false)
  h.queueMessage.mockResolvedValue(undefined)
  useApp.setState((s) => {
    s.toast = null
    s.modal = null
    s.jumpTo = null
    s.activeAccountId = 'acc'
    s.accounts.acc = {
      info: { id: 'acc', label: 'Work', serverUrl: 'https://cloud.example.com' },
      status: 'online',
      rooms: { room1: room() },
      roomsLoaded: true,
      tags: [],
      activeToken: 'room1',
      view: 'room',
      caps: { features: ['media-caption'], config: {} }
    } as never
    const c = emptyChat()
    c.loaded = true
    for (const id of [10, 11, 12]) c.byId[id] = message(id)
    c.ids = [10, 11, 12]
    c.newestId = 12
    s.chats = { [key]: c }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('sending a message', () => {
  it('shows it at once as being sent, and as sent once the server has it', async () => {
    const answer = deferred<ChatMessage>()
    h.api.send.mockReturnValueOnce(answer.promise)
    const sending = sendMessage('acc', 'room1', '  Hello  ')
    expect(chat().pending).toEqual([
      expect.objectContaining({ message: 'Hello', referenceId: expect.any(String) })
    ])
    const sent = h.api.send.mock.calls[0][1]
    expect(sent).toMatchObject({ message: 'Hello', referenceId: chat().pending[0].referenceId })
    answer.resolve(posted(sent, 13))
    await sending
    expect(chat().pending).toEqual([])
    expect(chat().ids).toEqual([10, 11, 12, 13])
    // Sending ends "keep it unread", and what's there is read
    expect(h.keepUnreadWhileOpen).toHaveBeenCalledWith(null)
    expect(h.scheduleMarkRead).toHaveBeenCalled()
  })

  it('sends nothing when there is nothing but spaces', async () => {
    await sendMessage('acc', 'room1', ' \n ')
    expect(h.api.send).not.toHaveBeenCalled()
    expect(chat().pending).toEqual([])
  })

  it('shows the message once when the poller brings it before the answer to the send', async () => {
    const answer = deferred<ChatMessage>()
    h.api.send.mockReturnValueOnce(answer.promise)
    const sending = sendMessage('acc', 'room1', 'Hello')
    const mine = posted(h.api.send.mock.calls[0][1], 13)
    applyMessages(key, [mine])
    expect(chat().pending).toEqual([])
    answer.resolve(mine)
    await sending
    expect(chat().ids).toEqual([10, 11, 12, 13])
  })

  it('gives each message its own reference id, and keeps them in the order written', async () => {
    h.api.send.mockReturnValue(new Promise(() => undefined))
    void sendMessage('acc', 'room1', 'one')
    void sendMessage('acc', 'room1', 'two')
    const refs = h.api.send.mock.calls.map((c) => c[1].referenceId)
    expect(new Set(refs).size).toBe(2)
    expect(chat().pending.map((p) => p.message)).toEqual(['one', 'two'])
  })

  it('puts it in the outbox when the connection went, to go by itself as written', async () => {
    h.api.send.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await sendMessage('acc', 'room1', 'Hello', { replyTo: 11, silent: true })
    const ref = h.api.send.mock.calls[0][1].referenceId
    expect(chat().pending).toEqual([])
    expect(h.scheduleMarkRead).not.toHaveBeenCalled()
    expect(h.queueMessage).toHaveBeenCalledWith('acc', 'room1', {
      text: 'Hello',
      referenceId: ref,
      tried: true,
      replyTo: 11,
      threadId: undefined,
      threadTitle: undefined,
      silent: true
    })
  })

  it('holds it in the outbox with the reason when the server refuses it', async () => {
    h.api.send.mockRejectedValueOnce(Object.assign(new Error('Message too long'), { status: 413 }))
    await sendMessage('acc', 'room1', 'Hello')
    expect(h.queueMessage.mock.calls[0][2]).toMatchObject({ text: 'Hello', error: 'Message too long' })
  })

  it('waits in the outbox without a connection, or behind messages waiting there', async () => {
    h.mustWait.mockReturnValue(true)
    await sendMessage('acc', 'room1', ' Later ', { threadId: 10, threadTitle: 'Plan' })
    expect(h.api.send).not.toHaveBeenCalled()
    expect(chat().pending).toEqual([])
    expect(h.queueMessage).toHaveBeenCalledWith('acc', 'room1', {
      text: 'Later',
      threadId: 10,
      threadTitle: 'Plan'
    })
  })

  it('takes the waiting copy away when the server answers without the message (it comes with the poll)', async () => {
    h.api.send.mockResolvedValueOnce(undefined)
    await sendMessage('acc', 'room1', 'Hello')
    expect(chat().pending).toEqual([])
    expect(chat().ids).toEqual([10, 11, 12])
  })

  it('sends a reply as a reply (not into a thread), and follows the conversation it is in', async () => {
    useApp.setState((s) => void (s.chats[key].byId[11] = message(11, { parent: message(10) })))
    h.api.send.mockImplementationOnce(async (_t, o) => posted(o, 13))
    await sendMessage('acc', 'room1', 'Agreed', { replyTo: 11, threadId: 10 })
    expect(h.api.send.mock.calls[0][1]).toMatchObject({ replyTo: 11, threadId: undefined })
    // The chain started at 10
    expect(h.followAfterReply).toHaveBeenCalledWith('acc', 'room1', 10)
  })

  it('sends into a thread with its id, and follows the thread', async () => {
    h.api.send.mockImplementationOnce(async (_t, o) => posted(o, 13))
    await sendMessage('acc', 'room1', 'In the thread', { threadId: 40 })
    expect(h.api.send.mock.calls[0][1]).toMatchObject({ threadId: 40, replyTo: undefined })
    expect(h.followAfterReply).toHaveBeenCalledWith('acc', 'room1', 40)
  })

  it('follows nothing for a message in the conversation itself', async () => {
    h.api.send.mockImplementationOnce(async (_t, o) => posted(o, 13))
    await sendMessage('acc', 'room1', 'Hi all')
    expect(h.followAfterReply).not.toHaveBeenCalled()
  })

  it('works in a conversation that isn’t loaded', async () => {
    useApp.setState((s) => void delete s.chats[key])
    h.api.send.mockImplementationOnce(async (_t, o) => posted(o, 13))
    await sendMessage('acc', 'room1', 'Hello')
    expect(chat()).toMatchObject({ ids: [13], pending: [] })
  })
})

describe('editing a message', () => {
  it('shows the edited message', async () => {
    h.api.edit.mockResolvedValueOnce(
      message(14, {
        systemMessage: 'message_edited',
        messageType: 'system',
        parent: message(12, { message: 'fixed' })
      })
    )
    expect(await editMessage('acc', 'room1', 12, ' fixed ')).toBe(true)
    expect(h.api.edit).toHaveBeenCalledWith('room1', 12, 'fixed')
    expect(chat().byId[12].message).toBe('fixed')
  })

  it('says so, and leaves the message as it was, when the edit fails', async () => {
    h.api.edit.mockRejectedValueOnce(new Error('Too late to edit'))
    expect(await editMessage('acc', 'room1', 12, 'fixed')).toBe(false)
    expect(chat().byId[12].message).toBe('m12')
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('Too late to edit') })
  })
})

describe('deleting a message', () => {
  const confirm = async (): Promise<void> => {
    const modal = useApp.getState().modal
    if (modal?.type !== 'confirm') throw new Error('No confirmation asked')
    await modal.onConfirm()
  }
  const deleted = (id: number): ChatMessage =>
    message(100 + id, {
      systemMessage: 'message_deleted',
      messageType: 'system',
      parent: message(id, { messageType: 'comment_deleted', message: 'Message deleted' })
    })

  it('asks first, then deletes it and shows it deleted', async () => {
    h.api.deleteMessage.mockImplementation(async (_t, id) => deleted(id))
    confirmDeleteMessage('acc', 'room1', message(12))
    expect(h.api.deleteMessage).not.toHaveBeenCalled()
    await confirm()
    expect(h.api.deleteMessage).toHaveBeenCalledWith('room1', 12)
    expect(chat().byId[12].messageType).toBe('comment_deleted')
  })

  it('deletes every file that was sent together with it', async () => {
    h.api.deleteMessage.mockImplementation(async (_t, id) => deleted(id))
    confirmDeleteMessage('acc', 'room1', message(12), [message(10), message(11), message(12)])
    await confirm()
    expect(h.api.deleteMessage.mock.calls.map((c) => c[1])).toEqual([10, 11, 12])
  })

  it('stops and says so when a delete fails', async () => {
    h.api.deleteMessage.mockImplementation(async (_t, id) => {
      if (id === 11) throw new Error('Forbidden')
      return deleted(id)
    })
    confirmDeleteMessage('acc', 'room1', message(12), [message(10), message(11), message(12)])
    await confirm()
    expect(h.api.deleteMessage).toHaveBeenCalledTimes(2)
    expect(chat().byId[10].messageType).toBe('comment_deleted')
    expect(chat().byId[12].messageType).toBe('comment')
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('Forbidden') })
  })
})

describe('reacting to a message', () => {
  it('shows your reaction at once and tells the server', async () => {
    h.api.react.mockResolvedValueOnce(undefined)
    await toggleReaction('acc', 'room1', chat().byId[12], '🎉')
    expect(chat().byId[12]).toMatchObject({ reactions: { '🎉': 1 }, reactionsSelf: ['🎉'] })
    expect(h.api.react).toHaveBeenCalledWith('room1', 12, '🎉')
  })

  it('takes yours back, leaving the others’', async () => {
    useApp.setState((s) => {
      s.chats[key].byId[12].reactions = { '👍': 2, '🎉': 1 }
      s.chats[key].byId[12].reactionsSelf = ['👍', '🎉']
    })
    h.api.unreact.mockResolvedValue(undefined)
    await toggleReaction('acc', 'room1', chat().byId[12], '👍')
    await toggleReaction('acc', 'room1', chat().byId[12], '🎉')
    expect(chat().byId[12]).toMatchObject({ reactions: { '👍': 1 }, reactionsSelf: [] })
    expect(h.api.unreact.mock.calls.map((c) => c[2])).toEqual(['👍', '🎉'])
    expect(h.api.react).not.toHaveBeenCalled()
  })

  it('says so when the server refuses it, and shows the reactions as they were', async () => {
    const before = structuredClone(chat().byId[12].reactions ?? {})
    h.api.react.mockRejectedValueOnce(new Error('offline'))
    await toggleReaction('acc', 'room1', chat().byId[12], '🎉')
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('offline') })
    expect(chat().byId[12].reactionsSelf ?? []).not.toContain('🎉')
    expect(chat().byId[12].reactions ?? {}).toEqual(before)
  })

  it('shows a reaction taken back again when the server refuses that', async () => {
    h.api.react.mockResolvedValueOnce(undefined)
    await toggleReaction('acc', 'room1', chat().byId[12], '🎉')
    const given = structuredClone(chat().byId[12].reactions)
    h.api.unreact.mockRejectedValueOnce(new Error('offline'))
    await toggleReaction('acc', 'room1', chat().byId[12], '🎉')
    expect(chat().byId[12].reactionsSelf).toContain('🎉')
    expect(chat().byId[12].reactions).toEqual(given)
  })
})

describe('read and unread', () => {
  it('marks the newest message unread and keeps it so while the conversation stays open', async () => {
    h.api.markUnread.mockResolvedValueOnce(room({ unreadMessages: 1, lastReadMessage: 11 }))
    await markUnread('acc', 'room1')
    expect(h.keepUnreadWhileOpen).toHaveBeenCalledWith(key)
    expect(theRoom()).toMatchObject({ unreadMessages: 1, lastReadMessage: 11 })
    // The "New Messages" line goes where it becomes unread
    expect(chat().unreadFromId).toBe(11)
  })

  it('asks for the conversations again when an older server answers without the conversation', async () => {
    h.api.markUnread.mockResolvedValueOnce([])
    await markUnread('acc', 'room1')
    expect(h.sync.refreshRooms).toHaveBeenCalled()
    expect(theRoom().unreadMessages).toBe(0)
  })

  it('doesn’t keep a conversation unread that isn’t open', async () => {
    useApp.setState((s) => void (s.accounts.acc.activeToken = 'other'))
    h.api.markUnread.mockResolvedValueOnce(room({ unreadMessages: 1, lastReadMessage: 11 }))
    await markUnread('acc', 'room1')
    expect(h.keepUnreadWhileOpen).not.toHaveBeenCalled()
  })

  it('marks everything from a message on unread by moving the marker to the message before it', async () => {
    h.api.markRead.mockResolvedValueOnce(room({ unreadMessages: 2, lastReadMessage: 10 }))
    await markUnreadFrom('acc', 'room1', chat().byId[11])
    expect(h.api.markRead).toHaveBeenCalledWith('room1', 10)
    expect(chat().unreadFromId).toBe(10)
  })

  it('takes the id before the message when nothing older is loaded', async () => {
    h.api.markRead.mockResolvedValueOnce(room({ unreadMessages: 3 }))
    await markUnreadFrom('acc', 'room1', chat().byId[10])
    expect(h.api.markRead).toHaveBeenCalledWith('room1', 9)
  })

  it('says so when marking unread fails', async () => {
    h.api.markUnread.mockRejectedValueOnce(new Error('offline'))
    await markUnread('acc', 'room1')
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('offline') })
    expect(theRoom().unreadMessages).toBe(0)
  })

  it('marks a conversation read from the list up to its last message', async () => {
    useApp.setState((s) => {
      const r = s.accounts.acc.rooms.room1
      r.unreadMessages = 4
      r.unreadMention = true
      r.lastMessage = message(30)
    })
    h.api.markRead.mockRejectedValueOnce(new Error('offline'))
    await markRoomRead('acc', 'room1')
    expect(h.api.markRead).toHaveBeenCalledWith('room1', 30)
    expect(theRoom()).toMatchObject({ unreadMessages: 0, unreadMention: false })
  })

  it('does nothing for a conversation without messages', async () => {
    useApp.setState((s) => void (s.accounts.acc.rooms.room1.lastMessage = []))
    await markRoomRead('acc', 'room1')
    expect(h.api.markRead).not.toHaveBeenCalled()
  })
})

describe('conversation settings', () => {
  it('shows a change at once, and puts it back when the server refuses it', async () => {
    h.api.setArchived.mockRejectedValueOnce(new Error('offline'))
    const archiving = setArchived('acc', 'room1', true)
    expect(theRoom().isArchived).toBe(true)
    await archiving
    expect(theRoom().isArchived).toBe(false)
    expect(toast()?.kind).toBe('error')

    h.api.setFavorite.mockRejectedValueOnce(new Error('offline'))
    await toggleFavorite('acc', 'room1')
    expect(theRoom().isFavorite).toBe(false)
    expect(h.api.setFavorite).toHaveBeenCalledWith('room1', true)
  })

  it('keeps a change the server took', async () => {
    h.api.setFavorite.mockResolvedValueOnce(undefined)
    await toggleFavorite('acc', 'room1')
    expect(theRoom().isFavorite).toBe(true)
  })

  it('mutes and unmutes to the usual level of the conversation, and refreshes the list after', async () => {
    h.api.setNotificationLevel.mockResolvedValue(undefined)
    expect(await setMuted('acc', 'room1', true)).toBe(true)
    expect(theRoom().notificationLevel).toBe(NotificationLevel.Never)
    expect(await setMuted('acc', 'room1', false)).toBe(true)
    expect(h.api.setNotificationLevel.mock.calls.map((c) => c[1])).toEqual([
      NotificationLevel.Never,
      NotificationLevel.Mention
    ])
    useApp.setState((s) => void (s.accounts.acc.rooms.room1.type = RoomType.OneToOne))
    await setMuted('acc', 'room1', false)
    expect(h.api.setNotificationLevel).toHaveBeenLastCalledWith('room1', NotificationLevel.Always)
    expect(h.sync.refreshRooms).toHaveBeenCalledTimes(3)
  })

  it('puts the notification level back when it couldn’t be changed', async () => {
    h.api.setNotificationLevel.mockRejectedValueOnce(new Error('offline'))
    expect(await setNotificationLevel('acc', 'room1', NotificationLevel.Always)).toBe(false)
    expect(theRoom().notificationLevel).toBe(NotificationLevel.Mention)
    expect(h.sync.refreshRooms).toHaveBeenCalled()
  })
})

describe('jumping to a message', () => {
  it('opens the conversation and loads what is around a message that isn’t loaded', async () => {
    h.api.context.mockResolvedValueOnce([message(4), message(5), message(6)])
    await jumpToMessage('acc', 'room1', 5)
    expect(h.api.context).toHaveBeenCalledWith('room1', 5, 30)
    expect(chat().ids).toEqual([4, 5, 6, 10, 11, 12])
    expect(useApp.getState().jumpTo).toEqual({ chatKey: key, id: 5 })
    await vi.advanceTimersByTimeAsync(4000)
    expect(useApp.getState().jumpTo).toBeNull()
  })

  it('doesn’t load a message that is there', async () => {
    await jumpToMessage('acc', 'room1', 11)
    expect(h.api.context).not.toHaveBeenCalled()
    expect(useApp.getState().jumpTo).toEqual({ chatKey: key, id: 11 })
  })

  it('leaves a later jump highlighted', async () => {
    await jumpToMessage('acc', 'room1', 11)
    await vi.advanceTimersByTimeAsync(2000)
    await jumpToMessage('acc', 'room1', 12)
    await vi.advanceTimersByTimeAsync(2000)
    expect(useApp.getState().jumpTo?.id).toBe(12)
  })

  it('says so for a conversation that isn’t in your list', async () => {
    await jumpToMessage('acc', 'gone', 5)
    expect(toast()?.kind).toBe('error')
    expect(useApp.getState().jumpTo).toBeNull()
  })
})

describe('sending files', () => {
  const inNextcloud = (name: string): Record<string, unknown> => ({
    id: name,
    name,
    path: `/Documents/${name}`
  })

  it('shares files from Nextcloud as one sending, with the text on the last', async () => {
    h.api.shareFile.mockResolvedValue(undefined)
    const res = await postFiles('acc', 'room1', [inNextcloud('a.pdf'), inNextcloud('b.pdf')] as never, {
      caption: 'Both drafts',
      replyTo: 11
    })
    expect(res).toEqual({ failed: [], textSent: true })
    const [first, second] = h.api.shareFile.mock.calls
    expect(first[1]).toBe('/Documents/a.pdf')
    expect(first[3]).toEqual({ replyTo: 11 })
    expect(second[3]).toEqual({ replyTo: 11, caption: 'Both drafts' })
    // Marked as sent together
    expect(first[2]).toMatch(/^hbfiles-[0-9a-f]{16}-1-2-/)
    expect(second[2]).toMatch(/^hbfiles-[0-9a-f]{16}-2-2-/)
    expect(h.api.send).not.toHaveBeenCalled()
  })

  it('sends the text as a message after the files on servers without captions', async () => {
    useApp.setState((s) => void (s.accounts.acc.caps = { features: [], config: {} } as never))
    h.api.shareFile.mockResolvedValue(undefined)
    h.api.send.mockImplementationOnce(async (_t, o) => posted(o, 13))
    const res = await postFiles('acc', 'room1', [inNextcloud('a.pdf')] as never, { caption: 'Draft' })
    expect(h.api.shareFile.mock.calls[0][3]).toEqual({})
    expect(h.api.send.mock.calls[0][1]).toMatchObject({ message: 'Draft' })
    expect(res.textSent).toBe(true)
  })

  it('hands back the files that couldn’t be sent, and says which', async () => {
    h.api.shareFile.mockImplementation(async (_t, path) => {
      if (path.endsWith('b.pdf')) throw new Error('Not found')
    })
    const files = [inNextcloud('a.pdf'), inNextcloud('b.pdf')]
    const res = await postFiles('acc', 'room1', files as never, { caption: 'Both' })
    expect(res.failed).toEqual([files[1]])
    // The text went with the file that failed
    expect(res.textSent).toBe(false)
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('b.pdf') })
  })

  it('posts a file from this computer that was uploaded already', async () => {
    h.api.postAttachment.mockResolvedValue(undefined)
    const file = {
      id: 'x',
      name: 'x.png',
      upload: { state: 'done', path: '/Talk/drafts/x.png', draft: true }
    }
    const res = await postFiles('acc', 'room1', [file] as never, { voice: true })
    expect(h.api.postAttachment.mock.calls[0]).toEqual([
      'room1',
      '/Talk/drafts/x.png',
      'x.png',
      expect.any(String),
      { messageType: 'voice-message' }
    ])
    expect(res.failed).toEqual([])
  })

  it('doesn’t post a file whose upload hasn’t finished', async () => {
    const file = { id: 'x', name: 'x.png', upload: { state: 'uploading' } }
    const res = await postFiles('acc', 'room1', [file] as never)
    expect(res.failed).toEqual([file])
    expect(h.api.postAttachment).not.toHaveBeenCalled()
  })

  it('uploads a file into the Talk folder and shares it', async () => {
    h.upload.mockResolvedValueOnce({ ok: true, path: '/Talk/notes.txt' })
    h.api.shareFile.mockResolvedValue(undefined)
    const file = {
      id: 'n',
      name: 'notes.txt',
      file: new File(['hello'], 'notes.txt', { type: 'text/plain' })
    }
    const res = await postFiles('acc', 'room1', [file] as never)
    expect(h.upload.mock.calls[0][0]).toMatchObject({ accountId: 'acc', remotePath: '/Talk/notes.txt' })
    expect(h.api.shareFile.mock.calls[0][1]).toBe('/Talk/notes.txt')
    expect(res.failed).toEqual([])
    expect(toast()?.text).toContain('notes.txt')
  })

  it('hands back an upload that was cancelled, without an error', async () => {
    h.upload.mockResolvedValueOnce({ ok: false, cancelled: true })
    const file = { id: 'n', name: 'notes.txt', file: new File(['hello'], 'notes.txt') }
    const res = await postFiles('acc', 'room1', [file] as never)
    expect(res.failed).toEqual([file])
    expect(toast()).toBeNull()
  })

  it('puts files in the outbox without a connection, with what they go with', async () => {
    h.mustWait.mockReturnValue(true)
    const files = [inNextcloud('a.pdf')]
    const res = await postFiles('acc', 'room1', files as never, { caption: 'Later', voice: true })
    expect(res).toEqual({ failed: [], textSent: true })
    expect(h.queueMessage).toHaveBeenCalledWith('acc', 'room1', {
      caption: 'Later',
      voice: true,
      text: 'Later',
      files
    })
    expect(h.api.shareFile).not.toHaveBeenCalled()
  })

  it('hands files back when the outbox can’t keep them', async () => {
    h.mustWait.mockReturnValue(true)
    h.queueMessage.mockRejectedValueOnce(new Error('disk full'))
    const files = [inNextcloud('a.pdf')]
    expect(await postFiles('acc', 'room1', files as never, { caption: 'x' })).toEqual({
      failed: files,
      textSent: false
    })
    expect(toast()).toMatchObject({ kind: 'error', text: expect.stringContaining('disk full') })
  })

  it('puts the files not sent yet in the outbox when the connection goes half way', async () => {
    h.api.shareFile
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('net::ERR_CONNECTION_REFUSED'))
    const files = [inNextcloud('a.pdf'), inNextcloud('b.pdf'), inNextcloud('c.pdf')]
    const res = await postFiles('acc', 'room1', files as never, { caption: 'All three' })
    expect(res).toEqual({ failed: [], textSent: true })
    expect(h.api.shareFile).toHaveBeenCalledTimes(2)
    const refs = h.api.shareFile.mock.calls.map((c) => c[2])
    const queued = h.queueMessage.mock.calls[0][2]
    expect(queued).toMatchObject({ text: 'All three', files: files.slice(1), tried: true })
    // The same sending, the same reference ids: the one tried may be there already
    expect((queued.referenceIds as string[])[0]).toBe(refs[1])
    expect(queued.referenceIds).toHaveLength(2)
    // Only the one that went is said to be sent (no toast: none were from this computer)
    expect(toast()).toBeNull()
  })

  it('sends nothing while the server’s capabilities aren’t known', async () => {
    useApp.setState((s) => void delete s.accounts.acc.caps)
    const files = [inNextcloud('a.pdf')]
    expect(await postFiles('acc', 'room1', files as never, { caption: 'x' })).toEqual({
      failed: files,
      textSent: false
    })
    expect(h.api.shareFile).not.toHaveBeenCalled()
  })
})

describe('copyText', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('copies through the app when the page may not (the call’s own window has the focus)', async () => {
    const copy = vi.fn(async () => {})
    vi.stubGlobal('navigator', {
      clipboard: { writeText: () => Promise.reject(new Error('Document is not focused')) }
    })
    vi.stubGlobal('window', {
      ...globalThis.window,
      hubbub: { ...globalThis.window?.hubbub, app: { copyText: copy } }
    })
    await copyText('https://cloud.example.com/call/abc', 'Link copied')
    expect(copy).toHaveBeenCalledWith('https://cloud.example.com/call/abc')
    expect(toast()).toMatchObject({ text: 'Link copied' })
  })
})

describe('Activity and the chat’s lists', () => {
  const view = (): string => useApp.getState().accounts.acc.view

  it('opens Activity where it was last, while that place still shows', () => {
    usePrefs.setState({ features: {}, activityPlace: {} })
    showActivity('acc')
    expect(view()).toBe('activity')
    usePrefs.setState({ activityPlace: { acc: 'calls' } })
    showActivity('acc')
    expect(view()).toBe('calls')
    usePrefs.setState({ activityPlace: { acc: 'followup' } })
    showActivity('acc')
    expect(view()).toBe('followup')
    // Calls switched off: its first place
    usePrefs.setState({ features: { calls: false }, activityPlace: { acc: 'calls' } })
    showActivity('acc')
    expect(view()).toBe('activity')
    // Nothing of it on: stays where it is
    usePrefs.setState({ features: { activity: false, followup: false, calls: false } })
    showChatList('acc', 'drafts')
    showActivity('acc')
    expect(view()).toBe('drafts')
    showActivity('gone')
    usePrefs.setState({ features: {} })
  })

  it('remembers the place Activity shows, for each server', () => {
    usePrefs.setState({ activityPlace: {} })
    startActivityMemory()
    showChatList('acc', 'unread')
    expect(usePrefs.getState().activityPlace).toEqual({})
    showActivity('acc')
    useApp.setState((s) => void (s.accounts.acc.view = 'calls'))
    expect(usePrefs.getState().activityPlace).toEqual({ acc: 'calls' })
    showChatList('acc', 'threads')
    expect(view()).toBe('threads')
    expect(usePrefs.getState().activityPlace).toEqual({ acc: 'calls' })
  })

  it('gathers the unread at the top when chosen, keeping the one opened from there until another is', () => {
    useApp.setState((s) => {
      s.accounts.acc.rooms = {
        room1: room({ unreadMessages: 2, lastActivity: 5 }),
        room2: room({ token: 'room2', displayName: 'Room 2' })
      }
      s.accounts.acc.activeToken = 'room2'
    })
    usePrefs.setState({ unreadConversations: 'list' })
    expect(sidebarCategories(useApp.getState().accounts.acc).some((c) => c.kind === 'unread')).toBe(false)
    usePrefs.setState({ unreadConversations: 'top' })
    const unreadOf = (): string[] =>
      sidebarCategories(useApp.getState().accounts.acc)
        .filter((c) => c.kind === 'unread')
        .flatMap((c) => c.rooms.map((r) => r.token))
    expect(unreadOf()).toEqual(['room1'])
    // Opened (and read): it stays while open
    useApp.setState((s) => void (s.accounts.acc.activeToken = 'room1'))
    expect(unreadOf()).toEqual(['room1'])
    useApp.setState((s) => void (s.accounts.acc.rooms.room1.unreadMessages = 0))
    expect(unreadOf()).toEqual(['room1'])
    // Another one opened: it goes back
    useApp.setState((s) => void (s.accounts.acc.activeToken = 'room2'))
    expect(unreadOf()).toEqual([])
    // Unread doesn't move with the others
    useApp.setState((s) => void (s.accounts.acc.rooms.room1.unreadMessages = 3))
    const movable = movableCategories(useApp.getState().accounts.acc).map((c) => c.id)
    expect(movable).not.toContain('unread')
    moveCategoryTo('acc', movable[movable.length - 1], 0)
    const after = sidebarCategories(useApp.getState().accounts.acc).map((c) => c.id)
    expect(after[0]).toBe('unread')
    expect(after[1]).toBe(movable[movable.length - 1])
    usePrefs.setState({ unreadConversations: 'list', categoryOrder: {} })
  })
})
