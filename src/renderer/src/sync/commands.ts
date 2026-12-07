import { t } from '@renderer/i18n'
import { RoomType, type Room } from '@shared/talk-types'
import { talk, TalkError } from '@renderer/api/talk'
import { requestCall } from '@renderer/calls/call'
import { splitMentions, type SlashCommand } from '@renderer/lib/commands'
import { hasFeature, setApp, showToast, useApp } from '@renderer/store/app'
import { openSearch } from '@renderer/components/rhs/Rhs'
import {
  callPeople,
  confirmLeaveRoom,
  joinListedRoom,
  openDirectMessage,
  openRoom,
  sendMessage,
  setMuted,
  setUserStatus,
  type PersonRef
} from './actions'
import { loadDirectory } from './people'
import { allowed } from './calendar-access'
import { clearOwnStatusMessage, saveOwnStatus } from './status'

// Runs slash commands (see lib/commands.ts).

export interface CommandContext {
  accountId: string
  token: string
  /** The native thread the command was typed in */
  threadId?: number
  /** Sends text where the command was typed (the conversation, or the thread) */
  send: (text: string) => void
  /** Puts text into the message box */
  setDraft: (text: string) => void
}

const STATUS: Record<string, [string, () => string]> = {
  away: ['away', () => t('notices:status.away')],
  online: ['online', () => t('notices:status.online')],
  dnd: ['dnd', () => t('notices:status.dnd')],
  offline: ['invisible', () => t('notices:status.offline')]
}

/** People by user id, with their names from the directory where known */
async function people(accountId: string, ids: string[]): Promise<PersonRef[]> {
  const directory = await loadDirectory(accountId).catch(() => null)
  return ids.map((id) => ({ id, name: directory?.people.find((p) => p.id === id)?.name ?? id }))
}

function needsMentions(command: SlashCommand, users: string[]): boolean {
  if (users.length) return false
  showToast(t('notices:commands.needsMention', { command: command.name, args: command.args }), 'error')
  return true
}

export async function runCommand(ctx: CommandContext, command: SlashCommand, args: string): Promise<void> {
  const { accountId, token } = ctx
  const api = talk(accountId)
  const account = useApp.getState().accounts[accountId]
  const room = account?.rooms[token]
  if (command.argsRequired && !args) {
    ctx.setDraft(`/${command.name} `)
    showToast(t('notices:commands.usage', { command: command.name, args: command.args }))
    return
  }

  try {
    switch (command.name) {
      case 'away':
      case 'online':
      case 'dnd':
      case 'offline': {
        const [status, label] = STATUS[command.name]
        await setUserStatus(accountId, status)
        showToast(t('notices:commands.statusNow', { status: label() }))
        break
      }
      case 'status':
        if (args) {
          if (await saveOwnStatus(accountId, null, { icon: null, message: args, clearAt: null }))
            showToast(t('notices:commands.statusMessageSet', { message: args }))
        } else {
          await clearOwnStatusMessage(accountId)
          showToast(t('notices:commands.statusMessageCleared'))
        }
        break
      case 'msg': {
        const { users, text } = splitMentions(args)
        // "/msg bob hi" works too
        const userId = users[0] ?? args.split(/\s+/)[0]
        const message = users.length ? text : args.slice(userId.length).trim()
        const dm = await openDirectMessage(accountId, userId)
        if (message) void sendMessage(accountId, dm, message)
        break
      }
      case 'call': {
        const { users } = splitMentions(args)
        if (users.length) await callPeople(accountId, await people(accountId, users))
        else await requestCall(accountId, token)
        break
      }
      case 'invite': {
        const { users } = splitMentions(args)
        if (needsMentions(command, users)) break
        if (room?.type === RoomType.OneToOne) {
          showToast(t('notices:commands.directIsTwo'), 'error')
          break
        }
        for (const id of users) await api.addParticipant(token, id)
        showToast(
          users.length === 1
            ? t('notices:commands.added', { name: users[0] })
            : t('notices:commands.addedPeople', { count: users.length })
        )
        break
      }
      case 'kick': {
        const { users } = splitMentions(args)
        if (needsMentions(command, users)) break
        const members = await api.participants(token)
        const m = members.find((x) => x.actorType === 'users' && x.actorId === users[0])
        if (!m) {
          showToast(t('notices:commands.notInConversation', { name: users[0] }), 'error')
          break
        }
        setApp({
          modal: {
            type: 'confirm',
            title: t('notices:commands.removeTitle', { name: m.displayName }),
            body: room
              ? t('notices:commands.removeBody', { name: m.displayName, conversation: room.displayName })
              : t('notices:commands.removeBodyHere', { name: m.displayName }),
            confirmLabel: t('common:actions.remove'),
            danger: true,
            onConfirm: () =>
              void api.removeAttendee(token, m.attendeeId).then(
                () => showToast(t('notices:commands.removed', { name: m.displayName })),
                (err) => showToast(errorText(err), 'error')
              )
          }
        })
        break
      }
      case 'join': {
        const name = args.replace(/^[~#]/, '').toLowerCase()
        const rooms = Object.values(account?.rooms ?? {})
        const found =
          rooms.find((r) => r.displayName.toLowerCase() === name) ??
          rooms.find((r) => r.displayName.toLowerCase().startsWith(name))
        if (found) {
          openRoom(accountId, found.token)
          break
        }
        const listed = await api.listedRooms(args).catch(() => [])
        if (listed[0]) await joinListedRoom(accountId, listed[0].token)
        else showToast(t('notices:commands.noSuchConversation', { name: args }), 'error')
        break
      }
      case 'leave':
        confirmLeaveRoom(accountId, token)
        break
      case 'mute':
      case 'unmute':
        if (await setMuted(accountId, token, command.name === 'mute'))
          showToast(command.name === 'mute' ? t('notices:commands.muted') : t('notices:commands.unmuted'))
        break
      case 'header':
        await api.setDescription(token, args)
        changeRoom(accountId, token, (r) => void (r.description = args))
        showToast(args ? t('notices:commands.descriptionUpdated') : t('notices:commands.descriptionRemoved'))
        break
      case 'rename':
        await api.rename(token, args)
        // Shown straight away, not when the list is next loaded
        changeRoom(accountId, token, (r) => void (r.displayName = r.name = args))
        break
      case 'me':
        ctx.send(`_${args}_`)
        break
      case 'shrug':
        // Escaped so Markdown keeps the backslash and underscores
        ctx.send(`${args ? `${args} ` : ''}¯\\\\\\_(ツ)\\_/¯`)
        break
      case 'code':
        ctx.send(`\`\`\`\n${args}\n\`\`\``)
        break
      case 'poll':
        if (!hasFeature(account, 'talk-polls')) throw new Error(t('notices:commands.noPolls'))
        if (room && (room.type === RoomType.OneToOne || room.type === RoomType.NoteToSelf)) {
          throw new Error(t('notices:commands.pollsNeedGroup'))
        }
        setApp({ modal: { type: 'poll', accountId, token, threadId: ctx.threadId, question: args } })
        break
      case 'meeting':
        if (!hasFeature(account, 'schedule-meeting')) {
          throw new Error(t('notices:commands.noMeetings'))
        }
        if (!allowed(accountId, 'change')) break
        setApp({ modal: { type: 'meeting', accountId, token } })
        break
      case 'search':
        openSearch(accountId, args)
        break
      case 'settings':
        setApp({ modal: { type: 'settings' } })
        break
      case 'help':
        ctx.setDraft('/')
        break
    }
  } catch (err) {
    showToast(`/${command.name}: ${errorText(err)}`, 'error')
  }
}

function errorText(err: unknown): string {
  if (err instanceof TalkError && err.status === 403) return t('notices:commands.notAllowed')
  return err instanceof Error ? err.message : String(err)
}

function changeRoom(accountId: string, token: string, fn: (r: Room) => void): void {
  setApp((s) => {
    const r = s.accounts[accountId]?.rooms[token]
    if (r) fn(r)
  })
}
