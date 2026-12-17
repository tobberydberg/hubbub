import { memo, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { withMentionIds } from '@renderer/lib/draft-mentions'
import {
  Copy,
  StickyNote,
  Languages,
  CornerUpLeft,
  Link,
  Link2,
  MailWarning,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Quote,
  SmilePlus,
  Trash2,
  Check,
  CheckCheck,
  AlarmClock,
  CalendarClock,
  Pin,
  PinOff,
  X,
  Forward,
  NotebookPen,
  MessageCircleReply,
  ListTodo,
  ListChecks,
  Mail
} from 'lucide-react'
import { ParticipantType, RoomType, type ChatMessage } from '@shared/talk-types'
import {
  formatFullDate,
  formatRelative,
  formatTime,
  isEmojiOnly,
  isFullMessage,
  isThreadRoot,
  mayDelete,
  reactions,
  rootOf,
  toEditableText,
  toEditableWithNames,
  previewText,
  toPlainText,
  toRenderable
} from '@renderer/lib/messages'
import { chatKey, hasFeature, setApp, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { actionsLeft } from '@renderer/lib/chat-style'
import { markThreadUnreadFrom, setThreadFollow, type ThreadEntry } from '@renderer/sync/threads'
import {
  confirmDeleteMessage,
  copyText,
  editMessage,
  markUnreadFrom,
  messageLink,
  openThread,
  toggleReaction
} from '@renderer/sync/actions'
import { Avatar } from '../common/Avatar'
import { EmojiPopover } from '../common/EmojiPopover'
import { openProfileCard } from '../common/ProfileCard'
import { Translation } from './Translation'
import { ReactionChip } from './ReactionChip'
import { canTranslate } from '@renderer/sync/ai'
import { canReplyPrivately, replyPrivately, saveToNoteToSelf } from '@renderer/sync/forward'
import { taskFromMessage } from '@renderer/sync/tasks'
import { useFeature, useFeatureOn } from '@renderer/sync/features'
import { roomTitle } from '@renderer/lib/rooms'
import { saveMessageAsNote } from '@renderer/sync/notes'
import { useStatusOf, type PersonStatus } from '@renderer/store/statuses'
import { STATUS_LABEL } from '@renderer/lib/status'
import { followUpOnMessage } from '@renderer/sync/followup'
import { startDrag } from '@renderer/lib/drag'
import { startChatSelect, toggleChatSelect, useChatSelect } from '@renderer/store/chat-select'
import { anchorFrom, Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { Attachments } from './Attachments'
import { MessageText } from './MessageText'
import { LinkPreview } from './LinkPreview'
import { firstLink } from '@renderer/lib/links'
import { toHubbubLink } from '@shared/deep-link'
import { PollCard } from './PollCard'
import { MessageEditor } from './MessageEditor'
import { pickTime, pinMessage, remindMe, removeReminder, unpinMessage } from '@renderer/sync/messaging'
import { choiceHint, formatAt, laterChoices } from '@renderer/lib/time'
import { talk } from '@renderer/api/talk'

export interface PostProps {
  accountId: string
  token: string
  msg: ChatMessage
  selfId?: string
  continuation: boolean
  /** Rendered inside the thread panel */
  inThread?: boolean
  /** The thread this post starts, shown as a Mattermost-style footer */
  thread?: ThreadEntry
  participantType?: number
  canEdit: boolean
  highlight?: boolean
  /** Files sent together, shown as this one message: all of their messages (see lib/file-batches.ts) */
  group?: ChatMessage[]
}

const isMac = window.hubbub.platform === 'darwin'
const EDIT_WINDOW = 24 * 3600
const DELETE_WINDOW = 6 * 3600

/**
 * Teams style: places the actions on someone else's message (`post`) at its right end, clear of the sender's
 * name on a short message (see actionsLeft). Measured as they show, before they're drawn.
 */
function placeActions(post: HTMLElement): void {
  requestAnimationFrame(() => {
    const content = post.querySelector<HTMLElement>(':scope > .post-content')
    const actions = content?.querySelector<HTMLElement>(':scope > .post-menu')
    if (!content || !actions?.offsetWidth) return
    const left = content.getBoundingClientRect().left
    // Where the name, the sender's status and the time end
    let nameEnd = 0
    for (const el of content.querySelectorAll<HTMLElement>(':scope > .post-header > *'))
      if (el.offsetWidth) nameEnd = Math.max(nameEnd, el.getBoundingClientRect().right - left)
    const at = actionsLeft(content.clientWidth, actions.offsetWidth, Math.ceil(nameEnd))
    actions.style.setProperty('--actions-left', `${at}px`)
    actions.style.setProperty('--actions-right', 'auto')
  })
}

const PIN_DURATIONS = [
  { labelKey: 'post.pinFor24Hours', seconds: 24 * 3600 },
  { labelKey: 'post.pinFor7Days', seconds: 7 * 24 * 3600 },
  { labelKey: 'post.pinFor30Days', seconds: 30 * 24 * 3600 },
  { labelKey: 'post.pinUntilUnpinned', seconds: null }
] as const

export const Post = memo(function Post(props: PostProps) {
  const { accountId, token, msg, selfId, continuation, inThread, thread } = props
  const { t } = useTranslation(['chat', 'common'])
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [translating, setTranslating] = useState(false)
  const [submenu, setSubmenu] = useState<'remind' | 'pin' | null>(null)
  const [reminder, setReminder] = useState<number | null>(null)
  const [emoji, setEmoji] = useState<Anchor | null>(null)
  const recent = usePrefs((s) => s.recentEmojis)
  const collapsed = usePrefs((s) => s.collapsedThreads)
  const linkPreviews = usePrefs((s) => s.linkPreviews)
  const teams = usePrefs((s) => s.chatLayout === 'teams')
  const notesOn = useFeature(accountId, 'notes')
  const mailOn = useFeature(accountId, 'mail')
  const followUpOn = useFeatureOn('followup')
  // Choosing messages to mail: this one chosen, or not (undefined: not choosing in this conversation)
  const chosen = useChatSelect((st) =>
    st.sel && st.sel.accountId === accountId && st.sel.token === token
      ? st.sel.ids.includes(msg.id)
      : undefined
  )
  // Their status now, next to their name (not for each message in a row)
  const theirStatus = useStatusOf(
    accountId,
    !continuation && msg.actorType === 'users' ? msg.actorId : undefined
  )
  // Your own as you set it (the server's list lags behind)
  const ownStatus = useApp((s) =>
    !continuation && msg.actorType === 'users' && msg.actorId === selfId
      ? s.accounts[accountId]?.ownStatus
      : undefined
  )
  const personStatus: PersonStatus | undefined = ownStatus
    ? {
        // Using Hubbub is being online, unless you chose a status (Nextcloud catches up at its heartbeat)
        status:
          ownStatus.status === 'invisible'
            ? 'offline'
            : ownStatus.status === 'offline' && !ownStatus.statusIsUserDefined
              ? 'online'
              : ownStatus.status,
        icon: ownStatus.icon,
        message: ownStatus.message
      }
    : theirStatus
  const key = chatKey(accountId, token)
  const editing = useApp((s) => s.editing?.chatKey === key && s.editing.id === msg.id)
  // Mentions by name, as in the message box
  const editText = useMemo(() => (editing ? toEditableWithNames(msg) : null), [editing, msg])

  const isSystem = !!msg.systemMessage
  const isDeleted = msg.messageType === 'comment_deleted'
  const isOwn = msg.actorType === 'users' && msg.actorId === selfId
  // Read receipts on our own messages: read by everyone once the common read marker passes them
  const readByAll = useApp(
    (s) => isOwn && (s.accounts[accountId]?.rooms[token]?.lastCommonReadMessage ?? 0) >= msg.id
  )
  const receipts = useApp(
    (s) =>
      (s.accounts[accountId]?.caps?.config.chat as { 'read-privacy'?: number } | undefined)?.[
        'read-privacy'
      ] === 0
  )
  const isModerator =
    props.participantType === ParticipantType.Owner || props.participantType === ParticipantType.Moderator
  const lastPinnedId = useApp((s) => s.accounts[accountId]?.rooms[token]?.lastPinnedId)
  const roomType = useApp((s) => s.accounts[accountId]?.rooms[token]?.type)
  const pinsSupported = useApp((s) => hasFeature(s.accounts[accountId], 'pinned-messages'))
  const remindersSupported = useApp((s) => hasFeature(s.accounts[accountId], 'remind-me-later'))
  // Talk lets moderators pin; in a one-to-one conversation both people are
  const canPin =
    pinsSupported && (roomType === RoomType.OneToOne || roomType === RoomType.NoteToSelf || isModerator)
  const age = Date.now() / 1000 - msg.timestamp
  const editable =
    props.canEdit && isOwn && !isDeleted && !isSystem && age < EDIT_WINDOW && toEditableText(msg) !== null
  const deletable =
    mayDelete(isOwn, props.participantType, roomType) && !isDeleted && !isSystem && age < DELETE_WINDOW
  const forwardable = !isDeleted && !isSystem
  const noteToSelf = useApp((s) => hasFeature(s.accounts[accountId], 'note-to-self'))
  const privately = useApp((s) => canReplyPrivately(s.accounts[accountId]?.rooms[token], msg, selfId))

  if (isSystem) {
    return (
      <div className="post system">
        <div className="post-gutter" />
        <div className="post-content">
          <div className="post-text">
            {toPlainText(msg)} <span className="post-time">{formatTime(msg.timestamp)}</span>
          </div>
        </div>
      </div>
    )
  }

  const r = toRenderable(msg, selfId)
  const files = props.group ? props.group.flatMap((m) => toRenderable(m, selfId).files) : r.files
  const rx = reactions(msg)
  const jumbo = !files.length && isEmojiOnly(r.markdown)
  // Like Mattermost: a preview of the first link in a text message
  const previewLink = linkPreviews && !isDeleted && !r.files.length && !r.poll ? firstLink(r.markdown) : null
  const showFooter = !inThread && !!thread && thread.replyCount > 0
  const parent = isFullMessage(msg.parent) ? msg.parent : null

  const close = (): void => {
    setMenu(null)
    setSubmenu(null)
  }
  const pinned = !!msg.metaData?.pinnedAt || lastPinnedId === msg.id
  const openRemind = (): void => {
    setSubmenu('remind')
    setReminder(null)
    void talk(accountId)
      .reminder(token, msg.id)
      .then((r) => setReminder(r?.timestamp ?? null))
  }
  const act = (fn: () => unknown) => (): void => {
    close()
    void fn()
  }

  const reply = (): void => openThread(accountId, token, rootOf(msg))
  /** In the thread panel: the thread this reply belongs to (null for its first message) */
  const threadRoot = (): number | null => {
    const rhs = useApp.getState().rhs
    return inThread && rhs?.type === 'thread' && rhs.rootId !== msg.id ? rhs.rootId : null
  }
  const markUnread = (): void => {
    const root = threadRoot()
    if (root !== null) markThreadUnreadFrom(accountId, token, root, msg.id)
    else void markUnreadFrom(accountId, token, msg)
  }
  const quoteReply = (): void =>
    setApp((s) => {
      s.replyTo[key] = msg
    })
  const startEdit = (): void => setApp({ editing: { chatKey: key, id: msg.id } })

  let body: ReactNode
  if (isDeleted) {
    body = <div className="post-text deleted">{t('post.deleted')}</div>
  } else if (editing) {
    body = (
      <MessageEditor
        accountId={accountId}
        initial={editText?.text ?? ''}
        onCancel={() => setApp({ editing: null })}
        onSave={async (text) => {
          const sent = withMentionIds(text, editText?.mentions ?? [])
          if (await editMessage(accountId, token, msg.id, sent)) setApp({ editing: null })
        }}
      />
    )
  } else {
    body = (
      <>
        {isThreadRoot(msg) && msg.threadTitle && !inThread && (
          <div className="thread-title">{msg.threadTitle}</div>
        )}
        {r.markdown && (
          <MessageText
            markdown={r.markdown}
            plain={msg.markdown === false}
            className={jumbo ? 'jumbo' : ''}
          />
        )}
        {translating && (
          <Translation
            accountId={accountId}
            text={toEditableText(msg) ?? toPlainText(msg)}
            onClose={() => setTranslating(false)}
          />
        )}
        {previewLink && <LinkPreview accountId={accountId} link={previewLink} />}
        {r.poll && (
          <PollCard
            accountId={accountId}
            token={token}
            pollId={r.poll.id}
            name={r.poll.name}
            canClose={isModerator}
          />
        )}
        <Attachments accountId={accountId} token={token} files={files} cards={!!props.group} />
      </>
    )
  }

  // The actions on hover: beside the message in Teams style (mirrored for your own), else at the row's end
  const actions = !isDeleted && !editing && (
    <div className="post-menu">
      {recent.slice(0, 3).map((e) => (
        <button
          key={e}
          className="quick-emoji"
          title={t('post.reactWith', { emoji: e })}
          onClick={() => void toggleReaction(accountId, token, msg, e)}
        >
          {e}
        </button>
      ))}
      <span className="menu-divider" />
      <button
        className="icon-btn"
        title={t('post.addReaction')}
        onClick={(e) => setEmoji(anchorFrom(e.currentTarget, 'right'))}
      >
        <SmilePlus size={18} />
      </button>
      {!inThread && (
        <button className="icon-btn" title={t('post.reply')} onClick={reply}>
          <CornerUpLeft size={18} />
        </button>
      )}
      <button
        className="icon-btn"
        title={t('post.more')}
        aria-haspopup="menu"
        data-row-menu
        onClick={(e) => setMenu(anchorFrom(e.currentTarget, 'right'))}
      >
        <MoreHorizontal size={18} />
      </button>
    </div>
  )

  return (
    <div
      className={[
        'post',
        isOwn && 'own',
        isDeleted && 'deleted',
        jumbo && !isDeleted && 'jumbo',
        continuation && 'continuation',
        (menu || emoji) && 'menu-open',
        r.mentionsSelf && !isOwn && 'mentions-me',
        editing && 'editing',
        props.highlight && 'highlight',
        chosen !== undefined && 'choosing',
        chosen && 'chosen'
      ]
        .filter(Boolean)
        .join(' ')}
      data-message-id={msg.id}
      onMouseEnter={teams && !isOwn ? (e) => placeActions(e.currentTarget) : undefined}
      onFocus={teams && !isOwn ? (e) => placeActions(e.currentTarget) : undefined}
      onClick={(e) => {
        if (chosen !== undefined && !isSystem) {
          e.preventDefault()
          toggleChatSelect(msg.id)
          return
        }
        // Mattermost shortcut: Alt+click a post to mark the conversation (or thread) unread from there
        if (e.altKey && (!inThread || threadRoot() !== null)) {
          e.preventDefault()
          markUnread()
        }
      }}
    >
      {chosen !== undefined && !isSystem && (
        <input
          type="checkbox"
          className="post-choose"
          checked={chosen}
          aria-label={t('post.choose')}
          onChange={() => toggleChatSelect(msg.id)}
          onClick={(e) => e.stopPropagation()}
        />
      )}
      <div
        className="post-gutter"
        draggable={!isSystem && chosen === undefined}
        title={isSystem ? undefined : t('post.dragHint')}
        onDragStart={(e) =>
          startDrag(e, {
            kind: 'message',
            accountId,
            token,
            id: msg.id,
            author: msg.actorDisplayName || t('guest'),
            text: toEditableWithNames(msg)?.text ?? toPlainText(msg),
            timestamp: msg.timestamp,
            room: useApp.getState().accounts[accountId]?.rooms[token]?.displayName
          })
        }
      >
        {continuation ? (
          <span className="post-time-hover" title={formatFullDate(msg.timestamp)}>
            {formatTime(msg.timestamp)}
          </span>
        ) : (
          <span
            className={msg.actorType === 'users' ? 'profile-link' : undefined}
            onClick={
              msg.actorType === 'users'
                ? (e) => openProfileCard(accountId, msg.actorId, msg.actorDisplayName, e.currentTarget)
                : undefined
            }
          >
            <Avatar
              accountId={accountId}
              userId={msg.actorType === 'users' ? msg.actorId : undefined}
              name={msg.actorDisplayName || t('guest')}
              size={32}
            />
          </span>
        )}
      </div>
      <div className="post-content">
        {!continuation && (
          <div className="post-header">
            <span
              draggable={msg.actorType === 'users'}
              onDragStart={(e) => {
                e.stopPropagation()
                startDrag(e, { kind: 'person', accountId, name: msg.actorDisplayName, userId: msg.actorId })
              }}
              className={`post-name${msg.actorType === 'users' ? ' profile-link' : ''}`}
              onClick={
                msg.actorType === 'users'
                  ? (e) => openProfileCard(accountId, msg.actorId, msg.actorDisplayName, e.currentTarget)
                  : undefined
              }
            >
              {msg.actorDisplayName || (msg.actorType === 'guests' ? t('guest') : t('post.unknown'))}
            </span>
            {msg.actorType === 'users' && personStatus && <PostStatus status={personStatus} />}
            {msg.actorType === 'bots' && <span className="post-tag">{t('post.bot')}</span>}
            {msg.actorType === 'guests' && <span className="post-tag">{t('guest')}</span>}
            {pinned && (
              <span
                className="post-pinned"
                title={
                  msg.metaData?.pinnedActorDisplayName
                    ? t('pinned.pinnedBy', { name: msg.metaData.pinnedActorDisplayName })
                    : t('post.pinned')
                }
              >
                <Pin size={12} /> {t('post.pinned')}
              </span>
            )}
            <span className="post-time" title={formatFullDate(msg.timestamp)}>
              {formatTime(msg.timestamp)}
            </span>
          </div>
        )}
        {parent && !inThread && (
          <div className="post-quote" onClick={() => openThread(accountId, token, rootOf(msg))}>
            <span className="quote-author">{parent.actorDisplayName}</span>
            <span className="quote-text">{previewText(parent) || t('attachment')}</span>
          </div>
        )}
        {body}
        {msg.lastEditTimestamp && !isDeleted && !editing ? (
          <span
            className="post-edited"
            title={t('post.editedAt', { date: formatFullDate(msg.lastEditTimestamp) })}
          >
            {t('post.edited')}
          </span>
        ) : null}

        {Object.keys(rx).length > 0 && (
          <div className="reactions">
            {Object.entries(rx).map(([e, count]) => (
              <ReactionChip
                key={e}
                accountId={accountId}
                token={token}
                messageId={msg.id}
                emoji={e}
                count={count}
                self={!!msg.reactionsSelf?.includes(e)}
                onToggle={() => void toggleReaction(accountId, token, msg, e)}
              />
            ))}
            <button
              className="reaction reaction-add"
              title={t('post.addReaction')}
              onClick={(ev) => setEmoji(anchorFrom(ev.currentTarget))}
            >
              <SmilePlus size={14} />
            </button>
          </div>
        )}

        {showFooter && thread && (
          <div className={`thread-footer${thread.unread ? ' unread' : ''}`}>
            <span className="thread-avatars">
              {thread.participants.slice(0, 3).map((p) => (
                <Avatar
                  key={`${p.actorType}/${p.actorId}`}
                  accountId={accountId}
                  userId={p.actorType === 'users' ? p.actorId : undefined}
                  name={p.name || t('guest')}
                  size={20}
                />
              ))}
            </span>
            <button className="reply-count" onClick={reply}>
              <MessageCircle size={14} />
              {t('threads.replies', { count: thread.replyCount })}
            </button>
            {thread.lastReplyId > 0 && (
              <span className="last-reply">
                {t('post.lastReply', { when: formatRelative(thread.lastActivity) })}
              </span>
            )}
            <FollowButton accountId={accountId} thread={thread} />
          </div>
        )}
        {isOwn && receipts && !isDeleted && !inThread && (
          <span
            className={`post-receipt${readByAll ? ' read' : ''}`}
            title={readByAll ? t('post.readByEveryone') : t('post.sent')}
          >
            {readByAll ? <CheckCheck size={14} /> : <Check size={14} />}
          </span>
        )}
        {teams && actions}
      </div>

      {!teams && actions}

      {menu && (
        <Menu anchor={menu} onClose={close}>
          {submenu === 'remind' ? (
            <>
              <MenuTitle>{t('post.remindMe')}</MenuTitle>
              {laterChoices().map((c) => (
                <MenuItem
                  key={c.label}
                  icon={<AlarmClock size={18} />}
                  label={c.label}
                  hint={choiceHint(c)}
                  onClick={act(() => remindMe(accountId, token, msg.id, c.at))}
                />
              ))}
              <MenuItem
                icon={<CalendarClock size={18} />}
                label={t('post.custom')}
                onClick={act(() =>
                  pickTime(
                    t('post.remindMe'),
                    t('post.setReminder'),
                    laterChoices()[3].at,
                    (at) => void remindMe(accountId, token, msg.id, at)
                  )
                )}
              />
              {reminder && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    icon={<X size={18} />}
                    label={t('post.removeReminder', { at: formatAt(reminder) })}
                    onClick={act(() => removeReminder(accountId, token, msg.id))}
                  />
                </>
              )}
            </>
          ) : submenu === 'pin' ? (
            <>
              <MenuTitle>{t('post.pinMessage')}</MenuTitle>
              {PIN_DURATIONS.map(({ labelKey, seconds }) => (
                <MenuItem
                  key={labelKey}
                  icon={<Pin size={18} />}
                  label={t(labelKey)}
                  onClick={act(() =>
                    pinMessage(
                      accountId,
                      token,
                      msg,
                      seconds ? Math.floor(Date.now() / 1000) + seconds : undefined
                    )
                  )}
                />
              ))}
            </>
          ) : (
            <>
              {!inThread && (
                <MenuItem
                  icon={<CornerUpLeft size={18} />}
                  label={t('post.replyInThread')}
                  onClick={act(reply)}
                />
              )}
              {msg.isReplyable !== false && !collapsed && (
                <MenuItem icon={<Quote size={18} />} label={t('post.quoteReply')} onClick={act(quoteReply)} />
              )}
              {(!inThread || threadRoot() !== null) && (
                <MenuItem
                  icon={<MailWarning size={18} />}
                  label={t('post.markUnread')}
                  hint={isMac ? t('post.altClickMac') : t('post.altClick')}
                  onClick={act(markUnread)}
                />
              )}
              {(remindersSupported || canPin) && <MenuSeparator />}
              {remindersSupported && (
                <MenuItem
                  icon={<AlarmClock size={18} />}
                  label={t('post.remindMeMenu')}
                  onClick={openRemind}
                />
              )}
              {canPin &&
                (pinned ? (
                  <MenuItem
                    icon={<PinOff size={18} />}
                    label={t('pinned.unpin')}
                    onClick={act(() => unpinMessage(accountId, token, msg.id))}
                  />
                ) : (
                  <MenuItem
                    icon={<Pin size={18} />}
                    label={t('post.pinMenu')}
                    onClick={() => setSubmenu('pin')}
                  />
                ))}
              <MenuSeparator />
              {r.markdown && canTranslate(accountId) && (
                <MenuItem
                  icon={<Languages size={18} />}
                  label={translating ? t('post.hideTranslation') : t('post.translate')}
                  onClick={act(() => setTranslating(!translating))}
                />
              )}
              {forwardable && (
                <>
                  <MenuItem
                    icon={<Forward size={18} />}
                    label={t('post.forward')}
                    onClick={act(() =>
                      setApp({ modal: { type: 'forward', accountId, token, messageId: msg.id } })
                    )}
                  />
                  {roomType !== RoomType.NoteToSelf && noteToSelf && (
                    <MenuItem
                      icon={<NotebookPen size={18} />}
                      label={t('post.saveToNoteToSelf')}
                      onClick={act(() => void saveToNoteToSelf(accountId, msg))}
                    />
                  )}
                </>
              )}
              {forwardable && followUpOn && (
                <MenuItem
                  icon={<ListChecks size={18} />}
                  label={t('post.followUpMenu')}
                  onClick={act(() =>
                    pickTime(
                      t('post.followUp'),
                      t('post.addToFollowUp'),
                      laterChoices()[3].at,
                      (at) => void followUpOnMessage(accountId, token, msg, at * 1000)
                    )
                  )}
                />
              )}
              {forwardable && mailOn && (
                <MenuItem
                  icon={<Mail size={18} />}
                  label={t('post.mailThese')}
                  onClick={act(() => startChatSelect(accountId, token, msg.id))}
                />
              )}
              {forwardable && (
                <MenuItem
                  icon={<ListTodo size={18} />}
                  label={t('post.addAsTask')}
                  onClick={act(() => void taskFromMessage(accountId, token, msg))}
                />
              )}
              {forwardable && notesOn && (
                <MenuItem
                  icon={<StickyNote size={18} />}
                  label={t('post.saveAsNote')}
                  onClick={act(() => {
                    const room = useApp.getState().accounts[accountId]?.rooms[token]
                    void saveMessageAsNote(accountId, {
                      text: toEditableWithNames(msg)?.text ?? toPlainText(msg),
                      author: msg.actorDisplayName || t('guest'),
                      timestamp: msg.timestamp,
                      room: room ? roomTitle(room) : ''
                    })
                  })}
                />
              )}
              {privately && (
                <MenuItem
                  icon={<MessageCircleReply size={18} />}
                  label={t('post.replyPrivately')}
                  onClick={act(() => void replyPrivately(accountId, msg))}
                />
              )}
              <MenuItem
                icon={<Copy size={18} />}
                label={t('post.copyText')}
                onClick={act(() => copyText(toEditableWithNames(msg)?.text ?? toPlainText(msg)))}
              />
              <MenuItem
                icon={<Link size={18} />}
                label={t('post.copyLink')}
                onClick={act(() => copyText(messageLink(accountId, token, msg.id), t('post.linkCopied')))}
              />
              <MenuItem
                icon={<Link2 size={18} />}
                label={t('post.copyHubbubLink')}
                onClick={act(() =>
                  copyText(toHubbubLink(messageLink(accountId, token, msg.id)), t('post.hubbubLinkCopied'))
                )}
              />
              {(editable || deletable) && <MenuSeparator />}
              {editable && (
                <MenuItem
                  icon={<Pencil size={18} />}
                  label={t('common:actions.edit')}
                  onClick={act(startEdit)}
                  hint="↑"
                />
              )}
              {deletable && (
                <MenuItem
                  icon={<Trash2 size={18} />}
                  label={t('common:actions.delete')}
                  danger
                  onClick={act(() => confirmDeleteMessage(accountId, token, msg, props.group))}
                />
              )}
            </>
          )}
        </Menu>
      )}
      {emoji && (
        <EmojiPopover
          anchor={emoji}
          onClose={() => setEmoji(null)}
          onSelect={(e) => {
            if (!msg.reactionsSelf?.includes(e)) void toggleReaction(accountId, token, msg, e)
          }}
        />
      )}
    </div>
  )
})

/** Mattermost's Follow / Following toggle for a thread: it's in Threads, and its replies notify. */
export function FollowButton({ accountId, thread }: { accountId: string; thread: ThreadEntry }) {
  const { t } = useTranslation(['chat', 'common'])
  return (
    <button
      className={`follow-btn${thread.following ? ' on' : ''}`}
      title={thread.following ? t('follow.followingTitle') : t('follow.followTitle')}
      onClick={(e) => {
        e.stopPropagation()
        void setThreadFollow(accountId, thread, !thread.following)
      }}
    >
      {thread.following ? t('follow.following') : t('follow.follow')}
    </button>
  )
}

/** Someone's status next to their name: their emoji (or a dot in their status color), and in words on hover */
function PostStatus({ status }: { status: PersonStatus }) {
  const words = [STATUS_LABEL[status.status] ?? status.status, status.message].filter(Boolean).join(' · ')
  if (status.icon)
    return (
      <span className="post-status-icon" title={words}>
        {status.icon}
      </span>
    )
  if (status.status === 'offline') return null
  return <span className={`post-status ${status.status}`} title={words} aria-label={words} />
}
