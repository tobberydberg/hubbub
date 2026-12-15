import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  Bold,
  Code,
  Italic,
  Link2,
  List,
  ListOrdered,
  MessagesSquare,
  FolderOpen,
  Paperclip,
  Presentation,
  Upload,
  Wand2,
  Quote,
  SendHorizontal,
  Smile,
  Strikethrough,
  X,
  BarChart3,
  BellOff,
  CalendarClock,
  ChevronDown,
  Clock,
  Mic,
  Blocks,
  RotateCcw
} from 'lucide-react'
import { RoomType, type MentionSuggestion } from '@shared/talk-types'
import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import { previewText, toEditableText } from '@renderer/lib/messages'
import { mentionText, mentionsIn, withMentionIds, type DraftMention } from '@renderer/lib/draft-mentions'
import { chatKey, hasFeature, setApp, showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { postFiles, sendMessage } from '@renderer/sync/actions'
import { NO_FILES, useAttachments, type PendingFile } from '@renderer/store/attachments'
import {
  addFiles,
  removeFile,
  sendFiles as sendWithFiles,
  stopWaiting,
  uploadNow
} from '@renderer/sync/attachments'
import { formatBytes } from '@renderer/lib/messages'
import { FileTypeIcon } from './Attachments'
import { useWaitingThumb } from './OutboxPost'
import { VoiceRecorder } from './VoiceRecorder'
import { SmartPicker } from './SmartPicker'
import { OfferTimes } from '../common/OfferTimes'
import { calendarOn } from '@renderer/sync/calendar-access'
import { aiErrorText, runTask, translateText, type TaskUpdate } from '@renderer/sync/ai'
import type { TaskStage } from '@renderer/lib/ai-tasks'
import { WritingHelp, type WritingJob } from './WritingHelp'
import { Avatar } from '../common/Avatar'
import { EmojiPopover } from '../common/EmojiPopover'
import { anchorFrom, Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { TypingIndicator, useTypingSignal } from './Typing'
import {
  commandInProgress,
  commandSuggestions,
  parseCommand,
  unescapeSlash,
  type SlashCommand
} from '@renderer/lib/commands'
import { runCommand } from '@renderer/sync/commands'
import { pickTime, scheduleMessage } from '@renderer/sync/messaging'
import { useFeature, useFeatureOn } from '@renderer/sync/features'
import { newWhiteboardIn } from '@renderer/sync/whiteboard'
import { choiceHint, laterChoices } from '@renderer/lib/time'
import {
  convertAtCaret,
  convertLastWord,
  emojiQuery,
  searchEmoji,
  type Conversion,
  type EmojiSuggestion
} from '@renderer/lib/emoji'

const isMac = window.hubbub.platform === 'darwin'

function autosize(el: HTMLTextAreaElement | null): void {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

/** Wraps the current selection with markdown markers, Mattermost formatting-bar style. */
function applyFormat(
  el: HTMLTextAreaElement,
  value: string,
  kind: string
): { value: string; caret: [number, number] } {
  const { selectionStart: a, selectionEnd: b } = el
  const sel = value.slice(a, b)
  const wrap = (pre: string, post = pre, placeholder = ''): { value: string; caret: [number, number] } => {
    const inner = sel || placeholder
    const next = value.slice(0, a) + pre + inner + post + value.slice(b)
    return { value: next, caret: [a + pre.length, a + pre.length + inner.length] }
  }
  const prefixLines = (prefix: (i: number) => string): { value: string; caret: [number, number] } => {
    const lineStart = value.lastIndexOf('\n', a - 1) + 1
    const block = value.slice(lineStart, b)
    const replaced = block
      .split('\n')
      .map((l, i) => prefix(i) + l)
      .join('\n')
    const next = value.slice(0, lineStart) + replaced + value.slice(b)
    return { value: next, caret: [lineStart + replaced.length, lineStart + replaced.length] }
  }
  switch (kind) {
    case 'bold':
      return wrap('**', '**', t('chat:composer.sample.bold'))
    case 'italic':
      return wrap('*', '*', t('chat:composer.sample.italic'))
    case 'strike':
      return wrap('~~', '~~', t('chat:composer.sample.strikethrough'))
    case 'code':
      return sel.includes('\n') ? wrap('```\n', '\n```') : wrap('`', '`', t('chat:composer.sample.code'))
    case 'link': {
      const text = sel || t('chat:composer.sample.linkText')
      const next = value.slice(0, a) + `[${text}](url)` + value.slice(b)
      const urlStart = a + text.length + 3
      return { value: next, caret: [urlStart, urlStart + 3] }
    }
    case 'quote':
      return prefixLines(() => '> ')
    case 'ul':
      return prefixLines(() => '- ')
    case 'ol':
      return prefixLines((i) => `${i + 1}. `)
    default:
      return { value, caret: [a, b] }
  }
}

const NO_MENTIONS: DraftMention[] = []

function mentionToken(s: MentionSuggestion): string {
  const id = s.mentionId ?? (s.source === 'calls' ? 'all' : s.source === 'groups' ? `group/${s.id}` : s.id)
  return /[\s/]/.test(id) ? `@"${id}"` : `@${id}`
}

interface ComposerProps {
  accountId: string
  token: string
  placeholder: string
  /** Set when composing inside the thread panel */
  thread?: { rootId: number; native: boolean }
  disabled?: boolean
}

export function Composer({ accountId, token, placeholder, thread, disabled }: ComposerProps) {
  const { t } = useTranslation(['chat', 'common'])
  const key = chatKey(accountId, token)
  const draftKey = thread ? `${key}#${thread.rootId}` : key
  const draft = useApp((s) => s.drafts[draftKey] ?? '')
  const mentions = useApp((s) => s.draftMentions[draftKey] ?? NO_MENTIONS)
  const files = useAttachments((s) => s.byDraft[draftKey] ?? NO_FILES)
  // Sent, and waiting for files still on their way up
  const waiting = useAttachments((s) => !!s.waiting[draftKey])
  const voiceSupported = useApp((s) => hasFeature(s.accounts[accountId], 'voice-message-sharing'))
  const roomName = useApp((s) => s.accounts[accountId]?.rooms[token]?.displayName ?? '')
  const [recording, setRecording] = useState(false)
  const aiOn = useFeatureOn('assistant')
  const whiteboardOn = useFeature(accountId, 'whiteboard')
  const [picker, setPicker] = useState<Anchor | null>(null)
  const [offer, setOffer] = useState(false)
  const replyTo = useApp((s) => (thread ? null : s.replyTo[key]))
  const threadsSupported = useApp((s) => hasFeature(s.accounts[accountId], 'threads'))
  const pollsSupported = useApp((s) => hasFeature(s.accounts[accountId], 'talk-polls'))
  const scheduling = useApp((s) => hasFeature(s.accounts[accountId], 'scheduled-messages'))
  const silentSupported = useApp((s) => hasFeature(s.accounts[accountId], 'silent-send'))
  const roomType = useApp((s) => s.accounts[accountId]?.rooms[token]?.type)
  const hasScheduled = useApp((s) => !!s.accounts[accountId]?.rooms[token]?.hasScheduledMessages)
  const [sendMenu, setSendMenu] = useState<Anchor | null>(null)
  const sendOnCtrlEnter = usePrefs((s) => s.sendOnCtrlEnter)
  const convertEmoticons = usePrefs((s) => s.convertEmoticons)
  const ref = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [attachMenu, setAttachMenu] = useState<Anchor | null>(null)
  const [emoji, setEmoji] = useState<Anchor | null>(null)
  /** Writing help at work, and the draft before it (for undo) */
  const [aiBusy, setAiBusy] = useState<{ label: string; abort: AbortController; stage?: TaskStage } | null>(
    null
  )
  const [aiDone, setAiDone] = useState<{ label: string; before: string; after: string } | null>(null)
  const [threadTitle, setThreadTitle] = useState<string | null>(null)
  const [suggest, setSuggest] = useState<{
    query: string
    start: number
    items: MentionSuggestion[]
    index: number
  } | null>(null)

  // Emoji: suggestions for ":name", and the last emoticon conversion, which Backspace undoes
  const [emojiSuggest, setEmojiSuggest] = useState<{
    start: number
    query: string
    items: EmojiSuggestion[]
    index: number
  } | null>(null)
  const emojiDismissed = useRef<string | null>(null)
  const lastConversion = useRef<(Conversion['undo'] & { after: string; caret: number }) | null>(null)
  /** Where the caret goes once the changed text is rendered */
  const caretAfterRender = useRef<number | null>(null)

  // Slash commands: suggestions while the command's name is typed, a usage hint after it
  const [commandIndex, setCommandIndex] = useState(0)
  const [commandsDismissed, setCommandsDismissed] = useState(false)
  const commands = commandsDismissed ? null : commandSuggestions(draft)
  const commandHint = commandInProgress(draft)
  useEffect(() => {
    setCommandIndex(0)
    setCommandsDismissed(false)
  }, [draft])

  // Typing signals belong to the conversation, so the thread panel's box doesn't send them
  const typing = useTypingSignal(accountId, token, !thread && !disabled)

  const setDraft = useCallback(
    (value: string, add?: DraftMention[]) =>
      setApp((s) => {
        if (value) s.drafts[draftKey] = value
        else delete s.drafts[draftKey]
        // Mentions whose name was deleted from the text are forgotten
        const kept = mentionsIn(value, add ?? s.draftMentions[draftKey] ?? [])
        if (kept.length) s.draftMentions[draftKey] = kept
        else delete s.draftMentions[draftKey]
      }),
    [draftKey]
  )
  /** The text as Talk gets it: mentions picked by name become user ids */
  const toSend = (text: string): string => withMentionIds(text, mentions)

  const runWritingHelp = async (job: WritingJob): Promise<void> => {
    const before = draft
    const abort = new AbortController()
    setAiDone(null)
    const busy = job.kind === 'rewrite' ? job.busy : t('composer.ai.translating', { language: job.to.name })
    setAiBusy({ label: busy, abort })
    // While it waits its turn on the server, say so
    const onUpdate = ({ stage }: TaskUpdate): void =>
      setAiBusy((b) => (b?.abort === abort ? { ...b, stage } : b))
    try {
      const after =
        job.kind === 'rewrite'
          ? await runTask(
              accountId,
              job.type,
              { ...job.extra, input: before },
              { signal: abort.signal, onUpdate }
            )
          : await translateText(accountId, before, job.to.id, { signal: abort.signal, onUpdate })
      if (abort.signal.aborted) return
      const text = after.trim()
      // Never leave the box empty, and don't overwrite what was typed in the meantime
      if (!text) throw new Error(t('composer.ai.noAnswer'))
      if ((useApp.getState().drafts[draftKey] ?? '') !== before) {
        showToast(t('composer.ai.changedMeanwhile'), 'error')
        return
      }
      setDraft(text)
      setAiDone({
        label: job.kind === 'rewrite' ? job.done : t('composer.ai.translated', { language: job.to.name }),
        before,
        after: text
      })
    } catch (err) {
      if (!abort.signal.aborted) showToast(t('composer.ai.failed', { error: aiErrorText(err) }), 'error')
    } finally {
      setAiBusy(null)
      // Back to typing (the menu took the focus)
      ref.current?.focus()
    }
  }

  useLayoutEffect(() => {
    autosize(ref.current)
    const caret = caretAfterRender.current
    caretAfterRender.current = null
    if (caret !== null) ref.current?.setSelectionRange(caret, caret)
  }, [draft])

  useEffect(() => {
    if (!disabled) ref.current?.focus()
  }, [draftKey, disabled])

  // Focus the box when a quote-reply is chosen
  useEffect(() => {
    if (replyTo) ref.current?.focus()
  }, [replyTo])

  // Mention autocomplete
  const query = suggest?.query
  useEffect(() => {
    if (query === undefined) return
    const timer = setTimeout(() => {
      talk(accountId)
        .mentions(token, query)
        .then((items) => setSuggest((s) => (s && s.query === query ? { ...s, items, index: 0 } : s)))
        .catch(() => undefined)
    }, 150)
    return () => clearTimeout(timer)
  }, [query, accountId, token])

  const updateSuggest = (value: string, caret: number): void => {
    const before = value.slice(0, caret)
    const m = /(^|\s)@([^\s@]*)$/.exec(before)
    if (m) {
      const start = caret - m[2].length - 1
      setSuggest((s) => ({ query: m[2], start, items: s?.items ?? [], index: 0 }))
    } else if (suggest) {
      setSuggest(null)
    }
  }

  const updateEmojiSuggest = (value: string, caret: number): void => {
    const q = emojiQuery(value, caret)
    if (!q || q.query === emojiDismissed.current) {
      if (emojiSuggest) setEmojiSuggest(null)
      return
    }
    emojiDismissed.current = null
    const items = searchEmoji(q.query)
    setEmojiSuggest(items.length ? { ...q, items, index: 0 } : null)
  }

  const insertEmoji = (s: EmojiSuggestion): void => {
    if (!emojiSuggest || !ref.current) return
    const caret = ref.current.selectionStart
    const text = `${s.emoji} `
    setDraft(draft.slice(0, emojiSuggest.start) + text + draft.slice(caret))
    setEmojiSuggest(null)
    caretAfterRender.current = emojiSuggest.start + text.length
  }

  /** As typed, with ":-) " or ":tada:" turned into the emoji when that's on */
  const onInput = (el: HTMLTextAreaElement): void => {
    let value = el.value
    let caret = el.selectionStart
    lastConversion.current = null
    const typedOne = value.length === draft.length + 1 && caret === el.selectionEnd
    const conversion = convertEmoticons && typedOne ? convertAtCaret(value, caret) : null
    if (conversion) {
      value = conversion.text
      caret = conversion.caret
      lastConversion.current = { ...conversion.undo, after: value, caret }
      caretAfterRender.current = caret
    }
    setDraft(value)
    updateSuggest(value, caret)
    updateEmojiSuggest(value, caret)
    if (value) typing.keystroke()
    else typing.stop()
  }

  const insertMention = (s: MentionSuggestion): void => {
    if (!suggest || !ref.current) return
    const caret = ref.current.selectionStart
    // Shown by name; "everyone" stays @all
    const picked =
      s.source === 'calls'
        ? { text: mentionToken(s), mentions }
        : mentionText(mentions, s.label, mentionToken(s))
    const token = `${picked.text} `
    const next = draft.slice(0, suggest.start) + token + draft.slice(caret)
    setDraft(next, picked.mentions)
    setSuggest(null)
    const pos = suggest.start + token.length
    requestAnimationFrame(() => ref.current?.setSelectionRange(pos, pos))
  }

  const extras = (): { replyTo?: number; threadId?: number; threadTitle?: string } =>
    thread
      ? thread.native
        ? { threadId: thread.rootId }
        : { replyTo: thread.rootId }
      : { replyTo: replyTo?.id, threadTitle: threadTitle?.trim() || undefined }

  const post = (text: string, silent = false): void => {
    void sendMessage(accountId, token, text, { ...extras(), ...(silent ? { silent: true } : {}) })
  }

  /** Clears the box after the message left it (sent, scheduled or run as a command) */
  const sent = (): void => {
    typing.stop()
    setDraft('')
    setThreadTitle(null)
    setSuggest(null)
    setEmojiSuggest(null)
    lastConversion.current = null
    if (replyTo) setApp((s) => void (s.replyTo[key] = null))
  }

  const withEmoji = (text: string): string => (convertEmoticons ? convertLastWord(text) : text)

  const sendLater = async (at: number): Promise<void> => {
    const text = unescapeSlash(withEmoji(toSend(draft).trim()))
    if (!text) return
    if (await scheduleMessage(accountId, token, text, at, extras())) sent()
  }

  /** Sends the waiting files (once uploaded), with the text going with the last one */
  const sendFiles = (text: string, silent = false): void => {
    if (waiting) return
    const caption = text ? unescapeSlash(withEmoji(text)) : undefined
    sent()
    void sendWithFiles(accountId, token, draftKey, { ...extras(), caption, silent })
  }

  const submit = (value = draft): void => {
    const text = toSend(value).trim()
    if (disabled || waiting) return
    if (files.length && value === draft) {
      sendFiles(text)
      return
    }
    if (!text) return
    const command = parseCommand(text)
    // Cleared first: a command may put text back into the box (/help, usage hints)
    sent()
    if (command) {
      void runCommand(
        {
          accountId,
          token,
          threadId: thread?.native ? thread.rootId : undefined,
          send: post,
          setDraft: (next) => {
            setDraft(next)
            requestAnimationFrame(() => ref.current?.focus())
          }
        },
        command.command,
        command.args
      )
    } else {
      post(unescapeSlash(withEmoji(text)))
    }
  }

  const editLastOwn = (): boolean => {
    const s = useApp.getState()
    const chat = s.chats[key]
    const selfId = s.accounts[accountId]?.user?.id
    if (!chat || !hasFeature(s.accounts[accountId], 'edit-messages')) return false
    for (let i = chat.ids.length - 1; i >= 0; i--) {
      const m = chat.byId[chat.ids[i]]
      if (
        m.actorType === 'users' &&
        m.actorId === selfId &&
        !m.systemMessage &&
        m.messageType === 'comment'
      ) {
        if (toEditableText(m) === null) return false
        setApp({ editing: { chatKey: key, id: m.id } })
        return true
      }
    }
    return false
  }

  const pickCommand = (c: SlashCommand, run: boolean): void => {
    if (run && !c.argsRequired && !c.args) submit(`/${c.name}`)
    else {
      setDraft(`/${c.name} `)
      requestAnimationFrame(() => ref.current?.focus())
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (commands?.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        setCommandIndex((i) => (i + d + commands.length) % commands.length)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        pickCommand(commands[commandIndex] ?? commands[0], e.key === 'Enter')
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setCommandsDismissed(true)
        return
      }
    }
    if (emojiSuggest) {
      const n = emojiSuggest.items.length
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        setEmojiSuggest({ ...emojiSuggest, index: (emojiSuggest.index + d + n) % n })
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        insertEmoji(emojiSuggest.items[emojiSuggest.index])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        emojiDismissed.current = emojiSuggest.query
        setEmojiSuggest(null)
        return
      }
    }
    // Backspace right after an emoticon became an emoji brings the emoticon back
    const conversion = lastConversion.current
    if (
      e.key === 'Backspace' &&
      conversion &&
      draft === conversion.after &&
      e.currentTarget.selectionStart === conversion.caret &&
      e.currentTarget.selectionEnd === conversion.caret
    ) {
      e.preventDefault()
      lastConversion.current = null
      caretAfterRender.current = conversion.caret
      setDraft(conversion.text)
      return
    }
    if (suggest && suggest.items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const d = e.key === 'ArrowDown' ? 1 : -1
        setSuggest({ ...suggest, index: (suggest.index + d + suggest.items.length) % suggest.items.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        insertMention(suggest.items[suggest.index])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSuggest(null)
        return
      }
    }
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      const mod = e.ctrlKey || e.metaKey
      if ((sendOnCtrlEnter && mod) || (!sendOnCtrlEnter && !e.shiftKey && !mod && !e.altKey)) {
        e.preventDefault()
        submit()
      }
      return
    }
    if (e.key === 'ArrowUp' && !draft && !files.length && !thread) {
      if (editLastOwn()) e.preventDefault()
      return
    }
    if (e.key === 'Escape' && replyTo) {
      setApp((s) => void (s.replyTo[key] = null))
    }
    const mod = isMac ? e.metaKey : e.ctrlKey
    if (mod && !e.shiftKey && (e.key === 'b' || e.key === 'i')) {
      e.preventDefault()
      format(e.key === 'b' ? 'bold' : 'italic')
    }
  }

  const format = (kind: string): void => {
    const el = ref.current
    if (!el) return
    const { value, caret } = applyFormat(el, draft, kind)
    setDraft(value)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret[0], caret[1])
    })
  }

  const insertText = (text: string): void => {
    const el = ref.current
    const pos = el?.selectionStart ?? draft.length
    setDraft(draft.slice(0, pos) + text + draft.slice(el?.selectionEnd ?? pos))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(pos + text.length, pos + text.length)
    })
  }

  const upload = (picked: File[]): void => {
    addFiles(accountId, token, draftKey, picked)
    requestAnimationFrame(() => ref.current?.focus())
  }
  const canSend = (!!draft.trim() || files.length > 0) && !disabled && !waiting
  const uploading = files.filter((f) => f.upload?.state === 'uploading').length

  const sendHint = sendOnCtrlEnter
    ? t('composer.hintCtrlEnter', { mod: isMac ? '⌘' : 'Ctrl' })
    : t('composer.hintShiftEnter')

  return (
    <div className="composer-wrap">
      <div className="composer">
        {commands && commands.length > 0 && (
          <div className="suggestion-list">
            <div className="suggestion-header">{t('composer.commands')}</div>
            {commands.map((c, i) => (
              <button
                key={c.name}
                className={`suggestion command${i === commandIndex ? ' selected' : ''}`}
                onMouseEnter={() => setCommandIndex(i)}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pickCommand(c, false)
                }}
              >
                <span className="cmd-name">
                  /{c.name}
                  {c.args && <span className="cmd-args"> {c.args}</span>}
                </span>
                <span className="sub">{c.description}</span>
              </button>
            ))}
          </div>
        )}
        {!commands?.length && commandHint && !suggest?.items.length && (
          <div className="command-hint">
            <b>/{commandHint.name}</b> {commandHint.args} — {commandHint.description}
          </div>
        )}
        {emojiSuggest && (
          <div className="suggestion-list">
            <div className="suggestion-header">
              {t('composer.emojiMatching', { query: emojiSuggest.query })}
            </div>
            {emojiSuggest.items.map((s, i) => (
              <button
                key={s.emoji}
                className={`suggestion emoji${i === emojiSuggest.index ? ' selected' : ''}`}
                onMouseEnter={() => setEmojiSuggest({ ...emojiSuggest, index: i })}
                onMouseDown={(e) => {
                  e.preventDefault()
                  insertEmoji(s)
                }}
              >
                <span className="emoji-char">{s.emoji}</span>
                <span>:{s.code}:</span>
              </button>
            ))}
          </div>
        )}
        {suggest && suggest.items.length > 0 && (
          <div className="suggestion-list">
            <div className="suggestion-header">{t('composer.mentions')}</div>
            {suggest.items.map((s, i) => (
              <button
                key={`${s.source}:${s.id}`}
                className={`suggestion${i === suggest.index ? ' selected' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  insertMention(s)
                }}
              >
                <Avatar
                  accountId={accountId}
                  userId={s.source === 'users' ? s.id : undefined}
                  name={s.label}
                  size={24}
                  status={s.source === 'users' ? (s.status ?? null) : null}
                />
                <span>{s.label}</span>
                <span className="sub">
                  {s.source === 'calls'
                    ? (s.details ?? t('composer.notifyEveryone'))
                    : `@${s.mentionId ?? s.id}`}
                </span>
              </button>
            ))}
          </div>
        )}
        {hasScheduled && !thread && (
          <button
            className="composer-scheduled"
            onClick={() => setApp({ rhs: { type: 'scheduled', accountId, token } })}
          >
            <Clock size={13} /> {t('composer.scheduledHere')}
          </button>
        )}
        {aiBusy && (
          <div className="composer-banner">
            <Wand2 size={14} />
            <span className="banner-text">
              {aiBusy.label}…
              {aiBusy.stage?.stage === 'scheduled' && (
                <span className="banner-sub">
                  {' '}
                  {aiBusy.stage.position
                    ? t('composer.ai.inLine', { count: aiBusy.stage.position, ordinal: true })
                    : t('composer.ai.waiting')}
                </span>
              )}
            </span>
            <button
              className="icon-btn small"
              onClick={() => aiBusy.abort.abort()}
              title={t('common:actions.cancel')}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {aiDone && aiDone.after === draft && (
          <div className="composer-banner">
            <Wand2 size={14} />
            <span className="banner-text">{t('composer.ai.done', { done: aiDone.label })}</span>
            <button
              className="link-btn"
              onClick={() => {
                setDraft(aiDone.before)
                setAiDone(null)
              }}
            >
              {t('common:actions.undo')}
            </button>
          </div>
        )}
        {replyTo && (
          <div className="composer-banner">
            <Quote size={14} />
            <span className="banner-text">
              <Trans
                t={t}
                i18nKey="composer.replyingTo"
                values={{ name: replyTo.actorDisplayName, preview: previewText(replyTo) }}
                components={{ b: <b /> }}
              />
            </span>
            <button
              className="icon-btn small"
              onClick={() => setApp((s) => void (s.replyTo[key] = null))}
              title={t('composer.cancelReply')}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {threadTitle !== null && (
          <input
            className="composer-title-input"
            placeholder={t('composer.threadTitle')}
            value={threadTitle}
            onChange={(e) => setThreadTitle(e.target.value)}
            autoFocus
          />
        )}
        {waiting && (
          <div className="composer-banner">
            <span className="spinner small" />
            <span className="banner-text">
              {uploading === 1
                ? t('composer.waitingOne')
                : uploading
                  ? t('composer.waitingMany', { n: uploading })
                  : t('composer.waitingAll')}
            </span>
            <button className="link-btn" onClick={() => stopWaiting(draftKey)}>
              {t('common:actions.cancel')}
            </button>
          </div>
        )}
        {files.length > 0 && (
          <div className="composer-files">
            {files.map((f) => (
              <AttachmentChip
                key={f.id}
                accountId={accountId}
                file={f}
                onRemove={() => removeFile(accountId, draftKey, f.id)}
                onRetry={() => void uploadNow(accountId, token, f.id)}
              />
            ))}
          </div>
        )}
        {recording && (
          <VoiceRecorder
            roomName={roomName}
            onDone={() => setRecording(false)}
            onSend={(file) =>
              void postFiles(
                accountId,
                token,
                [{ id: file.name, name: file.name, size: file.size, mime: file.type, file }],
                {
                  ...extras(),
                  voice: true
                }
              )
            }
          />
        )}
        <textarea
          hidden={recording}
          ref={ref}
          rows={1}
          value={draft}
          disabled={disabled}
          placeholder={disabled ? t('composer.readOnly') : placeholder}
          onChange={(e) => onInput(e.target)}
          onKeyDown={onKeyDown}
          onBlur={() =>
            setTimeout(() => {
              setSuggest(null)
              setEmojiSuggest(null)
            }, 150)
          }
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files)
            if (files.length) {
              e.preventDefault()
              upload(files)
            }
          }}
        />
        <div className="composer-toolbar">
          <button className="icon-btn small" title={t('composer.format.bold')} onClick={() => format('bold')}>
            <Bold size={16} />
          </button>
          <button
            className="icon-btn small"
            title={t('composer.format.italic')}
            onClick={() => format('italic')}
          >
            <Italic size={16} />
          </button>
          <button
            className="icon-btn small fmt-extra"
            title={t('composer.format.strikethrough')}
            onClick={() => format('strike')}
          >
            <Strikethrough size={16} />
          </button>
          <button className="icon-btn small" title={t('composer.format.link')} onClick={() => format('link')}>
            <Link2 size={16} />
          </button>
          <button className="icon-btn small" title={t('composer.format.code')} onClick={() => format('code')}>
            <Code size={16} />
          </button>
          <button
            className="icon-btn small fmt-extra"
            title={t('composer.format.quote')}
            onClick={() => format('quote')}
          >
            <Quote size={16} />
          </button>
          <button
            className="icon-btn small fmt-extra"
            title={t('composer.format.bulletedList')}
            onClick={() => format('ul')}
          >
            <List size={16} />
          </button>
          <button
            className="icon-btn small fmt-extra"
            title={t('composer.format.numberedList')}
            onClick={() => format('ol')}
          >
            <ListOrdered size={16} />
          </button>
          <span className="sep" />
          <button
            className={`icon-btn small${attachMenu ? ' active' : ''}`}
            title={t('composer.attach')}
            onClick={(e) => setAttachMenu(anchorFrom(e.currentTarget))}
            disabled={disabled}
          >
            <Paperclip size={16} />
          </button>
          {attachMenu && (
            <Menu anchor={attachMenu} onClose={() => setAttachMenu(null)}>
              <MenuItem
                icon={<Upload size={18} />}
                label={t('composer.uploadFromComputer')}
                onClick={() => {
                  setAttachMenu(null)
                  fileRef.current?.click()
                }}
              />
              <MenuItem
                icon={<FolderOpen size={18} />}
                label={t('composer.addFromFiles')}
                onClick={() => {
                  setAttachMenu(null)
                  setApp({
                    modal: {
                      type: 'files-picker',
                      accountId,
                      token,
                      threadId: thread?.native ? thread.rootId : undefined,
                      draftKey
                    }
                  })
                }}
              />
              {whiteboardOn && (
                <MenuItem
                  icon={<Presentation size={18} />}
                  label={t('composer.newWhiteboard')}
                  onClick={() => {
                    setAttachMenu(null)
                    newWhiteboardIn(accountId, token)
                  }}
                />
              )}
            </Menu>
          )}
          <button
            className="icon-btn small"
            title={t('composer.emoji')}
            onClick={(e) => setEmoji(anchorFrom(e.currentTarget))}
          >
            <Smile size={16} />
          </button>
          <button
            className={`icon-btn small${picker ? ' active' : ''}`}
            title={t('composer.smartPicker')}
            disabled={disabled}
            onClick={(e) => setPicker(anchorFrom(e.currentTarget))}
          >
            <Blocks size={16} />
          </button>
          {calendarOn(accountId) && (
            <button
              className="icon-btn small"
              title={t('composer.offerTimes')}
              disabled={disabled}
              onClick={() => setOffer(true)}
            >
              <CalendarClock size={16} />
            </button>
          )}
          {offer && (
            <OfferTimes
              accountId={accountId}
              onClose={() => setOffer(false)}
              onInsert={(text) => {
                const before =
                  ref.current?.value.slice(0, ref.current.selectionStart ?? draft.length) ?? draft
                insertText(`${before && !/\n$/.test(before) ? '\n' : ''}${text}`)
              }}
            />
          )}
          {picker && (
            <SmartPicker
              accountId={accountId}
              anchor={picker}
              onClose={() => setPicker(null)}
              onPick={(url) => {
                setPicker(null)
                const before =
                  ref.current?.value.slice(0, ref.current.selectionStart ?? draft.length) ?? draft
                insertText(`${before && !/\s$/.test(before) ? ' ' : ''}${url} `)
              }}
            />
          )}
          {voiceSupported && (
            <button
              className={`icon-btn small${recording ? ' active' : ''}`}
              title={t('composer.recordVoice')}
              disabled={disabled || recording}
              onClick={() => setRecording(true)}
            >
              <Mic size={16} />
            </button>
          )}
          {aiOn && (
            <WritingHelp
              accountId={accountId}
              disabled={!draft.trim() || !!aiBusy || !!disabled}
              onRun={(job) => void runWritingHelp(job)}
            />
          )}
          {!thread && threadsSupported && (
            <button
              className={`icon-btn small${threadTitle !== null ? ' active' : ''}`}
              title={t('composer.newThread')}
              onClick={() => setThreadTitle(threadTitle === null ? '' : null)}
            >
              <MessagesSquare size={16} />
            </button>
          )}
          {pollsSupported && roomType !== RoomType.OneToOne && roomType !== RoomType.NoteToSelf && (
            <button
              className="icon-btn small"
              title={t('composer.createPoll')}
              disabled={disabled}
              onClick={() =>
                setApp({
                  modal: {
                    type: 'poll',
                    accountId,
                    token,
                    threadId: thread?.native ? thread.rootId : undefined
                  }
                })
              }
            >
              <BarChart3 size={16} />
            </button>
          )}
          <span className="spacer" />
          <span className="send-group">
            <button
              className="send-btn"
              disabled={!canSend}
              onClick={() => submit()}
              title={t('common:actions.send')}
            >
              <SendHorizontal size={16} />
            </button>
            {(scheduling || silentSupported) && (
              <button
                className="send-more"
                disabled={!canSend}
                title={t('composer.sendMore')}
                onClick={(e) => setSendMenu(anchorFrom(e.currentTarget, 'right'))}
              >
                <ChevronDown size={14} />
              </button>
            )}
          </span>
          {sendMenu && (
            <Menu anchor={sendMenu} onClose={() => setSendMenu(null)}>
              {scheduling && files.length > 0 && <MenuTitle>{t('composer.filesNotLater')}</MenuTitle>}
              {scheduling && !files.length && (
                <>
                  <MenuTitle>{t('composer.sendLater')}</MenuTitle>
                  {laterChoices().map((c) => (
                    <MenuItem
                      key={c.label}
                      icon={<Clock size={18} />}
                      label={c.label}
                      hint={choiceHint(c)}
                      onClick={() => {
                        setSendMenu(null)
                        void sendLater(c.at)
                      }}
                    />
                  ))}
                  <MenuItem
                    icon={<CalendarClock size={18} />}
                    label={t('composer.customTime')}
                    onClick={() => {
                      setSendMenu(null)
                      pickTime(
                        t('composer.sendLater'),
                        t('composer.schedule'),
                        laterChoices()[3].at,
                        (at) => void sendLater(at)
                      )
                    }}
                  />
                </>
              )}
              {silentSupported && (
                <>
                  {scheduling && <MenuSeparator />}
                  <MenuItem
                    icon={<BellOff size={18} />}
                    label={t('composer.sendSilently')}
                    onClick={() => {
                      setSendMenu(null)
                      const text = draft.trim()
                      if (files.length) return sendFiles(text, true)
                      if (!text) return
                      sent()
                      post(unescapeSlash(withEmoji(text)), true)
                    }}
                  />
                </>
              )}
            </Menu>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            upload(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>
      <div className="composer-hint">
        {!thread && <TypingIndicator accountId={accountId} token={token} />}
        <span className="composer-hint-text">{draft || files.length ? sendHint : ''}</span>
      </div>
      {emoji && <EmojiPopover anchor={emoji} onClose={() => setEmoji(null)} onSelect={insertText} />}
    </div>
  )
}

/** A file waiting in the message box: a picture's preview or the file's kind, its name and size, and
 *  how far its upload is */
function AttachmentChip({
  accountId,
  file,
  onRemove,
  onRetry
}: {
  accountId: string
  file: PendingFile
  onRemove: () => void
  onRetry: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  // Waiting for the connection after a restart: from the copy kept of it
  const src = useWaitingThumb(accountId, file)
  const up = file.upload
  const fraction = up?.total ? Math.min(1, up.sent / up.total) : 0
  return (
    <div
      className={`composer-file${src ? ' image' : ''}${up ? ` ${up.state === 'waiting' ? 'offline-copy' : up.state}` : ''}`}
      title={
        up?.state === 'failed'
          ? t('composer.file.uploadFailedTitle', { name: file.name, error: up.error ?? '' })
          : up?.state === 'waiting'
            ? t('composer.file.waitingTitle', { name: file.name })
            : file.path
              ? t('composer.file.fromFiles', { name: file.name })
              : file.name
      }
    >
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="composer-file-icon">
          <FileTypeIcon mime={file.mime} />
        </span>
      )}
      <span className="composer-file-text">
        <span className="composer-file-name">{file.name}</span>
        <span className="composer-file-size">
          {up?.state === 'failed'
            ? t('composer.file.uploadFailed')
            : up?.state === 'waiting'
              ? t('composer.file.waiting')
              : up?.state === 'uploading'
                ? t('composer.file.progress', {
                    percent: Math.floor(fraction * 100),
                    total: formatBytes(up.total)
                  })
                : [file.size !== undefined ? formatBytes(file.size) : '', file.path ? 'Nextcloud' : '']
                    .filter(Boolean)
                    .join(' · ')}
        </span>
        {up?.state === 'uploading' && (
          <span className="composer-file-bar">
            <span style={{ width: `${fraction * 100}%` }} />
          </span>
        )}
      </span>
      {up?.state === 'failed' && (
        <button className="composer-file-retry" title={t('common:actions.tryAgain')} onClick={onRetry}>
          <RotateCcw size={12} />
        </button>
      )}
      <button
        className="composer-file-remove"
        title={up?.state === 'uploading' ? t('composer.file.cancelUpload') : t('common:actions.remove')}
        onClick={onRemove}
      >
        <X size={12} />
      </button>
    </div>
  )
}

export function MessageEditor({
  initial,
  onSave,
  onCancel
}: {
  initial: string
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => autosize(ref.current), [value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  return (
    <div className="edit-box">
      <div className="composer">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onCancel()
            } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (value.trim()) onSave(value)
            }
          }}
        />
      </div>
      <div className="edit-hint">
        <Trans
          t={t}
          i18nKey="composer.editHint"
          components={{
            cancel: <button onClick={onCancel} />,
            save: <button onClick={() => value.trim() && onSave(value)} />
          }}
        />
      </div>
    </div>
  )
}
