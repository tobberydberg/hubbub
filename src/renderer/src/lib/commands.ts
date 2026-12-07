// Slash commands, as in Mattermost: a message starting with "/" and a known command runs it instead
// of being sent. Unknown commands are sent as they are (Talk bots often react to "/something"), and
// "//" sends a message that starts with a slash.

import { t } from '@renderer/i18n'

export interface SlashCommand {
  name: string
  aliases?: string[]
  /** Usage of the arguments, e.g. "@someone [message]" (in the window's language) */
  readonly args?: string
  /** The command does nothing without arguments */
  argsRequired?: boolean
  /** In the window's language */
  readonly description: string
}

/** A command whose texts are asked for when shown, so they follow the language */
function command(
  name: string,
  describe: () => string,
  more: { aliases?: string[]; args?: () => string; argsRequired?: boolean } = {}
): SlashCommand {
  return {
    name,
    ...(more.aliases ? { aliases: more.aliases } : {}),
    ...(more.argsRequired ? { argsRequired: true } : {}),
    get description() {
      return describe()
    },
    get args() {
      return more.args?.()
    }
  }
}

export const COMMANDS: SlashCommand[] = [
  command('away', () => t('chat:commands.description.away')),
  command('online', () => t('chat:commands.description.online')),
  command('dnd', () => t('chat:commands.description.dnd')),
  command('offline', () => t('chat:commands.description.offline')),
  command('status', () => t('chat:commands.description.status'), {
    args: () => t('chat:commands.args.optionalMessage')
  }),
  command('msg', () => t('chat:commands.description.msg'), {
    aliases: ['dm'],
    args: () => t('chat:commands.args.someoneMessage'),
    argsRequired: true
  }),
  command('call', () => t('chat:commands.description.call'), {
    args: () => t('chat:commands.args.optionalPeople')
  }),
  command('invite', () => t('chat:commands.description.invite'), {
    aliases: ['add'],
    args: () => t('chat:commands.args.people'),
    argsRequired: true
  }),
  command('kick', () => t('chat:commands.description.kick'), {
    aliases: ['remove'],
    args: () => t('chat:commands.args.someone'),
    argsRequired: true
  }),
  command('join', () => t('chat:commands.description.join'), {
    args: () => t('chat:commands.args.conversation'),
    argsRequired: true
  }),
  command('leave', () => t('chat:commands.description.leave')),
  command('mute', () => t('chat:commands.description.mute')),
  command('unmute', () => t('chat:commands.description.unmute')),
  command('header', () => t('chat:commands.description.header'), {
    aliases: ['purpose'],
    args: () => t('chat:commands.args.text')
  }),
  command('rename', () => t('chat:commands.description.rename'), {
    args: () => t('chat:commands.args.name'),
    argsRequired: true
  }),
  command('me', () => t('chat:commands.description.me'), {
    args: () => t('chat:commands.args.action'),
    argsRequired: true
  }),
  command('poll', () => t('chat:commands.description.poll'), {
    args: () => t('chat:commands.args.question')
  }),
  command('meeting', () => t('chat:commands.description.meeting')),
  command('shrug', () => t('chat:commands.description.shrug'), {
    args: () => t('chat:commands.args.optionalMessage')
  }),
  command('code', () => t('chat:commands.description.code'), {
    args: () => t('chat:commands.args.text'),
    argsRequired: true
  }),
  command('search', () => t('chat:commands.description.search'), {
    args: () => t('chat:commands.args.terms'),
    argsRequired: true
  }),
  command('settings', () => t('chat:commands.description.settings')),
  command('help', () => t('chat:commands.description.help'))
]

function find(name: string): SlashCommand | undefined {
  const n = name.toLowerCase()
  return COMMANDS.find((c) => c.name === n || c.aliases?.includes(n))
}

/** The command a message runs, or null to send it as a message. */
export function parseCommand(text: string): { command: SlashCommand; args: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return null
  const command = find(m[1])
  if (!command) return null
  return { command, args: (m[2] ?? '').trim() }
}

/** "//text" is sent as "/text" */
export function unescapeSlash(text: string): string {
  return text.startsWith('//') ? text.slice(1) : text
}

/** Commands for the suggestion list while the first word is being typed ("/", "/ca", …). */
export function commandSuggestions(draft: string): SlashCommand[] | null {
  const m = /^\/([a-z]*)$/i.exec(draft)
  if (!m) return null
  const prefix = m[1].toLowerCase()
  return COMMANDS.filter((c) => c.name.startsWith(prefix) || c.aliases?.some((a) => a.startsWith(prefix)))
}

/** The known command being typed, for a usage hint ("/msg …"). */
export function commandInProgress(draft: string): SlashCommand | null {
  const m = /^\/([a-z]+)\s/i.exec(draft)
  return m ? (find(m[1]) ?? null) : null
}

/**
 * Splits arguments into mentioned user ids (as the mention autocomplete inserts them: @alice or
 * @"user id") and the rest of the text.
 */
export function splitMentions(args: string): { users: string[]; text: string } {
  const users: string[] = []
  let rest = args
  const re = /^\s*@(?:"([^"]+)"|(\S+))/
  for (let m = re.exec(rest); m; m = re.exec(rest)) {
    users.push(m[1] ?? m[2])
    rest = rest.slice(m[0].length)
  }
  return { users, text: rest.trim() }
}
