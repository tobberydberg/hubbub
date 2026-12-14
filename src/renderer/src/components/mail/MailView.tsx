import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import {
  Copy,
  Archive,
  BookmarkPlus,
  CheckSquare,
  Clock,
  Crown,
  Filter,
  FolderInput,
  Inbox,
  Lock,
  Mail,
  MailOpen,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Settings,
  Star,
  Tag,
  Trash2,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailFolderRole, MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { mailAccountLabel } from '@renderer/lib/mail-accounts'
import { shortName } from '@renderer/lib/mail-compose'
import { folderName, labelName, roleName } from '@renderer/lib/mail-folders'
import type { Conversation } from '@renderer/lib/mail-threads'
import { setApp, useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import {
  archive,
  clearSelection,
  currentFolder,
  deleteMessages,
  forward,
  leaveUnified,
  listRows,
  loadList,
  loadMail,
  openPlace,
  refreshMail,
  reply,
  roleFolder,
  scheduledAction,
  searchMail,
  selectAll,
  selectedMessages,
  selectRow,
  setJunk,
  setSeen,
  setStarred,
  shownRole,
  unifiedShown,
  newMessage,
  snoozeMessages,
  step,
  undoLast,
  moveMessages
} from '@renderer/sync/mail'
import { useMailAccountNames } from '@renderer/sync/mail-accounts'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { copyText } from '@renderer/sync/actions'
import { useFeature } from '@renderer/sync/features'
import { Modal } from '../common/Modal'
import { KeptSearchNote, OfflineNotice } from '../common/PendingChanges'
import { OutboxList, OutboxReader } from './Outbox'
import { Menu, MenuItem, anchorFrom, useMenuState, type Anchor } from '../common/Menu'
import { MailComposer } from './MailComposer'
import { ComposeBars } from './ComposeBars'
import { DiscussInChat } from './DiscussInChat'
import { VipBadge } from '../common/VipStar'
import { startDrag } from '@renderer/lib/drag'
import { isVip, useVip } from '@renderer/sync/vip'
import { KeyLookupDialog } from './KeyLookup'
import { ruleSenders, sendersToRule } from '@renderer/sync/mail-rules'
import { FolderPicker, LabelPicker, MessageMenu, SnoozePicker } from './MailMenus'
import { MailReader } from './MailReader'
import { MAIL_DRAG } from './MailSidebar'
import { dateLocale } from '@renderer/lib/locale'

// Mail: the messages of the folder (or search) on the left, newest first and grouped into conversations,
// and the conversation open on the right. Click to open, Cmd/Ctrl-click and Shift-click to select more;
// the toolbar acts on the selection. Most things have a key (press ? for them).

const when = (ms: number): string => {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
  if (now.getTime() - ms < 6 * 86_400_000) return d.toLocaleDateString(dateLocale(), { weekday: 'short' })
  return d.toLocaleDateString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  })
}

const typing = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null
  return (
    !!e &&
    (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable)
  )
}

const GO: Record<string, MailFolderRole> = { i: 'inbox', s: 'sent', d: 'drafts', a: 'archive', t: 'trash' }

export function MailView({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const state = useMail((s) => s.accounts[accountId])
  const compose = useMail((s) => s.compose)
  const source = useMail((s) => s.source)
  const shown = useFeature(accountId, 'mail')
  const kind = usePrefs((s) => s.mailInvitationSource[accountId] ?? 'nextcloud')
  const listWidth = usePrefs((s) => s.mailListWidth)
  const [help, setHelp] = useState(false)

  useEffect(() => {
    if (!state || state.backend !== kind) void loadMail(accountId)
  }, [accountId, state, kind])

  // All accounts switched off (or one account left) while shown: the first account's inbox instead
  const unified = usePrefs((s) => s.mailUnified[accountId])
  const accountCount = state?.accounts?.length ?? 0
  useEffect(() => leaveUnified(accountId), [accountId, unified, accountCount])

  // Keys, while Mail shows and nothing is being typed
  const go = useRef<number>(0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // The composer floats beside the mail: Mail's keys work outside it, not in it
      if (useApp.getState().modal || (e.target as Element | null)?.closest?.('.mail-compose')) return
      if (typing(e.target) || e.altKey) return
      const mod = e.metaKey || e.ctrlKey
      const sel = (): MailSummary[] => selectedMessages(accountId)
      const open = useMail.getState().accounts[accountId]?.open
      const latest = open?.messages[open.messages.length - 1]
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        selectAll(accountId)
        return
      }
      if (mod) return
      if (Date.now() - go.current < 1500 && GO[e.key]) {
        go.current = 0
        // To All accounts' folder, when there's one for it
        if (unifiedShown(accountId).includes(GO[e.key]))
          return void openPlace(accountId, { kind: 'unified', role: GO[e.key] })
        const place = useMail.getState().accounts[accountId]?.place
        const account =
          place?.kind === 'folder' ? place.account : useMail.getState().accounts[accountId]?.accounts?.[0]?.id
        const f = account && roleFolder(accountId, account, GO[e.key])
        if (f && account) void openPlace(accountId, { kind: 'folder', account, folder: f.id })
        return
      }
      const handled = (): void => e.preventDefault()
      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          handled()
          return step(accountId, 1, e.shiftKey)
        case 'k':
        case 'ArrowUp':
          handled()
          return step(accountId, -1, e.shiftKey)
        case 'J':
          handled()
          return step(accountId, 1, true)
        case 'K':
          handled()
          return step(accountId, -1, true)
        case 'c':
          handled()
          return void newMessage(accountId)
        case 'r':
          if (latest) {
            handled()
            void reply(accountId, latest, 'reply')
          }
          return
        case 'a':
          if (latest) {
            handled()
            void reply(accountId, latest, 'all')
          }
          return
        case 'l':
          if (latest) {
            handled()
            void reply(accountId, latest, 'list')
          }
          return
        case 'f':
          if (latest) {
            handled()
            void forward(accountId, [latest])
          }
          return
        case 'e':
          handled()
          return void archive(accountId, sel())
        case '#':
        case 'Delete':
        case 'Backspace':
          handled()
          return void deleteMessages(accountId, sel())
        case '!':
          handled()
          return void setJunk(accountId, sel(), true)
        case 's': {
          handled()
          const ms = sel()
          return void setStarred(accountId, ms, !ms.every((m) => m.flagged))
        }
        case 'u': {
          handled()
          const ms = sel()
          return void setSeen(
            accountId,
            ms,
            ms.some((m) => !m.seen)
          )
        }
        case 'x': {
          handled()
          const key = useMail.getState().accounts[accountId]?.open?.key
          if (key) selectRow(accountId, key, 'toggle')
          return
        }
        case 'z':
          handled()
          return undoLast()
        case '/':
          handled()
          document.querySelector<HTMLInputElement>('.mail-search input')?.focus()
          return
        case 'g':
          go.current = Date.now()
          return
        case '?':
          handled()
          setHelp(true)
          return
        case 'Escape':
          clearSelection(accountId)
          return
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [accountId])

  const setup = state?.accounts && !state.accounts.length
  return (
    <main className={`center mail-view${state?.open ? ' reading' : ''}`}>
      {setup || (!shown && !state?.accounts) ? (
        <MailSetup accountId={accountId} error={state?.error} />
      ) : (
        <>
          <div
            className="mail-list-pane"
            style={listWidth ? ({ '--mail-list-width': `${listWidth}px` } as CSSProperties) : undefined}
          >
            {state?.place?.kind === 'scheduled' ? (
              <ScheduledList accountId={accountId} />
            ) : state?.place?.kind === 'outbox' ? (
              <OutboxList accountId={accountId} />
            ) : (
              <MailList accountId={accountId} />
            )}
          </div>
          <ListResizer />
          <div className="mail-reader-pane">
            {state?.place?.kind === 'outbox' ? (
              <OutboxReader accountId={accountId} />
            ) : (
              <MailReader accountId={accountId} />
            )}
          </div>
        </>
      )}
      {compose?.accountId === accountId && <MailComposer key={compose.id} />}
      <ComposeBars accountId={accountId} />
      <KeyLookupDialog />
      <DiscussInChat />
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {source && (
        <Modal
          title={
            source.headers
              ? source.subject
                ? t('mailUx.headers.title', { subject: source.subject })
                : t('mailUx.headers.titleNoSubject')
              : source.subject
                ? t('view.sourceOf', { subject: source.subject })
                : t('view.sourceOfMessage')
          }
          size="large"
          onClose={() => useMail.setState((s) => void (s.source = null))}
          footer={
            <button
              className="btn btn-tertiary"
              onClick={() =>
                void copyText(
                  source.text,
                  source.headers ? t('mailUx.headers.copied') : t('mailUx.headers.sourceCopied')
                )
              }
            >
              <Copy size={15} /> {t('mailUx.headers.copy')}
            </button>
          }
        >
          <pre className={`mail-source${source.headers ? ' mail-source-headers' : ''}`} tabIndex={0}>
            {/* eslint-disable-next-line i18next/no-literal-string -- the message's own text, cut short */}
            {source.text.length > 2_000_000 ? `${source.text.slice(0, 2_000_000)}\n…` : source.text}
          </pre>
        </Modal>
      )}
    </main>
  )
}

/** Dragging the edge between the list and the reader */
function ListResizer() {
  const { t } = useTranslation('mail')
  const start = (e: MouseEvent): void => {
    e.preventDefault()
    const pane = (e.currentTarget as HTMLElement).previousElementSibling as HTMLElement | null
    if (!pane) return
    const left = pane.getBoundingClientRect().left
    const move = (ev: globalThis.MouseEvent): void => {
      const width = Math.max(280, Math.min(720, ev.clientX - left))
      pane.style.setProperty('--mail-list-width', `${width}px`)
    }
    const up = (ev: globalThis.MouseEvent): void => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      usePrefs.getState().set({ mailListWidth: Math.max(280, Math.min(720, ev.clientX - left)) })
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }
  return <div className="mail-resizer" onMouseDown={start} title={t('view.dragWidth')} />
}

function MailSetup({ accountId, error }: { accountId: string; error?: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const kind = sourceOf(accountId)
  return (
    <div className="empty-state mail-setup">
      <Mail size={56} strokeWidth={1.5} />
      <h2>{t('common:apps.mail')}</h2>
      <p>{t('setup.text')}</p>
      {error && <p className="error">{error}</p>}
      <div className="mail-setup-actions">
        <button
          className="btn btn-primary"
          onClick={() => setApp({ modal: { type: 'settings', tab: 'mail', section: 'account' } })}
        >
          <Settings size={16} /> {t('setup.setUp')}
        </button>
        <button className="btn btn-tertiary" onClick={() => void loadMail(accountId)}>
          <RefreshCw size={16} /> {t('common:actions.tryAgain')}
        </button>
      </div>
      <p className="mail-setup-note">{kind === 'imap' ? t('setup.nowImap') : t('setup.nowNextcloud')}</p>
    </div>
  )
}

const SENT_ROLES = new Set(['sent', 'drafts'])

function MailList({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const state = useMail((s) => s.accounts[accountId])
  const grouped = usePrefs((s) => s.mailConversations)
  const [query, setQuery] = useState(state?.query ?? '')
  const rowMenu = useMenuState<MailSummary[]>()
  const [picker, setPicker] = useState<{ kind: 'move' | 'label' | 'snooze'; anchor: Anchor } | null>(null)
  const moreMenu = useMenuState()
  const list = state?.list
  const [vipOnly, setVipOnly] = useState(false)
  const vips = useVip((st) => st.accounts[accountId])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => listRows(accountId), [accountId, list, grouped])
  // VIPs only: the conversations shown here with mail from one of them
  const rows = useMemo(
    () =>
      vipOnly
        ? all.filter((c) => c.messages.some((m) => m.from.some((f) => isVip(accountId, { email: f.email }))))
        : all,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, vipOnly, vips, accountId]
  )
  const folder = currentFolder(accountId)
  const unified = state?.place?.kind === 'unified' ? state.place.role : undefined
  const name = unified
    ? t('unified.listName', { folder: roleName(unified) })
    : folder
      ? folderName(folder)
      : ''
  const selected = new Set(state?.selected ?? [])
  const many = (state?.selected.length ?? 0) > 1
  const role = shownRole(accountId)
  const toRecipients = !!role && SENT_ROLES.has(role)
  // All accounts: each row says whose it is (by the name you gave the account; its address on hover)
  const names = useMailAccountNames(accountId)
  const accountOf = (account: string) => state?.accounts?.find((a) => a.id === account)
  const emailOf = (account: string): string => accountOf(account)?.email || account
  // Moving and labels are within one account
  const oneAccount = new Set(selectedMessages(accountId).map((m) => m.account)).size <= 1

  useEffect(() => setQuery(state?.query ?? ''), [state?.query])

  const scroll = (e: React.UIEvent<HTMLDivElement>): void => {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 300) void loadList(accountId, true)
  }

  const click = (e: MouseEvent, c: Conversation): void => {
    if (e.shiftKey) selectRow(accountId, c.key, 'range')
    else if (e.metaKey || e.ctrlKey) selectRow(accountId, c.key, 'toggle')
    else selectRow(accountId, c.key, 'open')
  }

  const contextMenu = (e: MouseEvent, c: Conversation): void => {
    e.preventDefault()
    if (!selected.has(c.key)) selectRow(accountId, c.key, 'open')
    rowMenu.open({ x: e.clientX, y: e.clientY }, selectedMessages(accountId))
  }

  const saveSearch = (): void => {
    const q = state?.query.trim()
    if (!q) return
    setApp({
      modal: {
        type: 'ask-name',
        title: t('list.saveSearchTitle'),
        placeholder: t('list.saveSearchName'),
        confirmLabel: t('common:actions.save'),
        initial: q,
        onSubmit: async (n) => {
          if (!n.trim()) return false
          const prefs = usePrefs.getState()
          const mine = prefs.mailSavedSearches[accountId] ?? []
          prefs.set({
            mailSavedSearches: {
              ...prefs.mailSavedSearches,
              [accountId]: [...mine, { id: crypto.randomUUID().slice(0, 8), name: n.trim(), query: q }]
            }
          })
        }
      }
    })
  }

  const ms = (): MailSummary[] => selectedMessages(accountId)
  return (
    <>
      <div className="mail-list-head">
        <div className="mail-list-title">
          <span className="mail-list-name">{state?.query ? t('common:actions.search') : name}</span>
          {state?.query && <span className="mail-list-in">{t('list.inFolder', { name })}</span>}
          <span className="mail-list-actions">
            {!!vips?.emails.length && (
              <button
                className={`icon-btn${vipOnly ? ' active' : ''}`}
                title={vipOnly ? t('list.showAll') : t('list.vipOnly')}
                aria-pressed={vipOnly}
                onClick={() => setVipOnly(!vipOnly)}
              >
                <Crown size={16} />
              </button>
            )}
            <button
              className="icon-btn"
              title={t('list.refresh')}
              onClick={() => void refreshMail(accountId)}
              disabled={list?.loading}
            >
              <RefreshCw size={16} className={list?.loading ? 'spin' : undefined} />
            </button>
            <button
              className="icon-btn"
              title={t('list.more')}
              onClick={(e) => moreMenu.open(anchorFrom(e.currentTarget, 'right'), true)}
            >
              <MoreHorizontal size={16} />
            </button>
          </span>
        </div>
        <form
          className="files-search mail-search"
          onSubmit={(e) => {
            e.preventDefault()
            void searchMail(accountId, query)
          }}
        >
          <Search size={14} />
          <input
            placeholder={name ? t('list.searchIn', { name }) : t('list.searchMail')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('')
                if (state?.query) void searchMail(accountId, '')
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
          {query && (
            <button
              type="button"
              title={t('list.clear')}
              onClick={() => {
                setQuery('')
                void searchMail(accountId, '')
              }}
            >
              <X size={14} />
            </button>
          )}
        </form>
      </div>
      {many && (
        <div className="mail-selection">
          <span className="mail-selection-count">
            {t('list.selected', { count: state?.selected.length ?? 0 })}
          </span>
          <button
            className="icon-btn"
            title={t('list.markReadUnread')}
            onClick={() =>
              void setSeen(
                accountId,
                ms(),
                ms().some((m) => !m.seen)
              )
            }
          >
            <MailOpen size={16} />
          </button>
          <button
            className="icon-btn"
            title={t('list.starKey')}
            onClick={() => void setStarred(accountId, ms(), !ms().every((m) => m.flagged))}
          >
            <Star size={16} />
          </button>
          <button
            className="icon-btn"
            title={t('list.archiveKey')}
            onClick={() => void archive(accountId, ms())}
          >
            <Archive size={16} />
          </button>
          {oneAccount && (
            <button
              className="icon-btn"
              title={t('list.moveTo')}
              onClick={(e) => setPicker({ kind: 'move', anchor: anchorFrom(e.currentTarget) })}
            >
              <FolderInput size={16} />
            </button>
          )}
          {oneAccount && (
            <button
              className="icon-btn"
              title={t('list.labels')}
              onClick={(e) => setPicker({ kind: 'label', anchor: anchorFrom(e.currentTarget) })}
            >
              <Tag size={16} />
            </button>
          )}
          <button
            className="icon-btn"
            title={t('list.snooze')}
            onClick={(e) => setPicker({ kind: 'snooze', anchor: anchorFrom(e.currentTarget) })}
          >
            <Clock size={16} />
          </button>
          {ruleSenders(accountId, ms()).length > 0 && (
            <button
              className="icon-btn"
              title={t('list.sendersToRule')}
              onClick={() => sendersToRule(accountId, ms())}
            >
              <Filter size={16} />
            </button>
          )}
          <button
            className="icon-btn"
            title={t('list.deleteKey')}
            onClick={() => void deleteMessages(accountId, ms())}
          >
            <Trash2 size={16} />
          </button>
          <button
            className="icon-btn"
            title={t('list.clearSelection')}
            onClick={() => clearSelection(accountId)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <OfflineNotice accountId={accountId} part="mail" ownServer={sourceOf(accountId) === 'imap'} />
      {list?.kept && <KeptSearchNote />}
      <div
        className="mail-list"
        onScroll={scroll}
        role="listbox"
        aria-multiselectable="true"
        tabIndex={0}
        aria-activedescendant={state?.open ? `mail-row-${encodeURIComponent(state.open.key)}` : undefined}
      >
        {list?.error && <div className="mail-list-error">{list.error}</div>}
        {!list || (list.loading && !list.messages.length) ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : !rows.length ? (
          <div className="mail-list-none">
            <Inbox size={36} strokeWidth={1.5} />
            {state?.query ? t('list.noMatch') : t('list.empty')}
          </div>
        ) : (
          rows.map((c) => {
            const top = c.messages[0]
            const people = toRecipients
              ? t('message.toList', { names: [...top.to, ...top.cc].map(shortName).join(', ') })
              : [...new Map(c.messages.map((m) => [m.from[0]?.email ?? '', shortName(m.from[0])])).values()]
                  .reverse()
                  .slice(0, 3)
                  .join(', ')
            const isOpen = state?.open?.key === c.key
            const snoozedUntil = state?.snoozed[c.key]
            return (
              <div
                key={c.key}
                id={`mail-row-${encodeURIComponent(c.key)}`}
                role="option"
                aria-selected={selected.has(c.key)}
                className={`mail-row${c.unread ? ' unread' : ''}${selected.has(c.key) ? ' selected' : ''}${isOpen ? ' open' : ''}`}
                onClick={(e) => click(e, c)}
                onContextMenu={(e) => contextMenu(e, c)}
                draggable
                onDragStart={(e) => {
                  if (!selected.has(c.key)) selectRow(accountId, c.key, 'open')
                  // To another part too: an event, a conversation, Follow up
                  startDrag(e, {
                    kind: 'mail',
                    accountId,
                    subject: top.subject,
                    from: {
                      email: top.from[0]?.email ?? '',
                      ...(top.from[0]?.name ? { name: top.from[0].name } : {})
                    },
                    date: top.date,
                    key: c.key,
                    ...(top.messageId ? { messageId: top.messageId } : {})
                  })
                  e.dataTransfer.setData(MAIL_DRAG, c.key)
                }}
              >
                <input
                  type="checkbox"
                  className="mail-row-check"
                  checked={selected.has(c.key)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    selectRow(
                      accountId,
                      c.key,
                      (e.nativeEvent as globalThis.MouseEvent).shiftKey ? 'range' : 'toggle'
                    )
                  }
                  title={t('list.select')}
                />
                <div className="mail-row-main">
                  <div className="mail-row-top">
                    <span className="mail-row-from">
                      {top.draft && <span className="mail-draft-tag">{t('list.draft')}</span>}
                      {people || t('message.nobody')}
                    </span>
                    <VipBadge accountId={accountId} email={top.from[0]?.email} />
                    {c.messages.length > 1 && <span className="mail-row-count">{c.messages.length}</span>}
                    {top.encrypted && (
                      <span title={t('list.encrypted')}>
                        <Lock size={12} className="mail-row-icon" />
                      </span>
                    )}
                    {c.hasAttachments && <Paperclip size={13} className="mail-row-icon" />}
                    {top.answered && <Send size={12} className="mail-row-icon" />}
                    {unified && (
                      <span className="mail-row-account" title={emailOf(top.account)}>
                        {mailAccountLabel(names, accountOf(top.account), top.account)}
                      </span>
                    )}
                    <span className="mail-row-date" title={new Date(top.date).toLocaleString(dateLocale())}>
                      {snoozedUntil ? t('list.back', { when: when(snoozedUntil) }) : when(top.date)}
                    </span>
                  </div>
                  <div className="mail-row-subject">
                    {top.subject || t('message.noSubject')}
                    {[...new Set(c.messages.flatMap((m) => m.labels))].slice(0, 3).map((l) => (
                      <span key={l} className="mail-label">
                        {ncTagNames.get(l) ?? labelName(l)}
                      </span>
                    ))}
                  </div>
                  {top.preview && <div className="mail-row-preview">{top.preview}</div>}
                </div>
                <button
                  className={`mail-row-star${c.flagged ? ' on' : ''}`}
                  title={c.flagged ? t('list.unstar') : t('list.star')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void setStarred(accountId, c.messages, !c.flagged)
                  }}
                >
                  <Star size={15} />
                </button>
              </div>
            )
          })
        )}
        {list?.loading && !!list.messages.length && (
          <div className="mail-list-more">
            <div className="spinner small" />
          </div>
        )}
      </div>
      {rowMenu.state && (
        <MessageMenu
          accountId={accountId}
          anchor={rowMenu.state.anchor}
          messages={rowMenu.state.data}
          onClose={rowMenu.close}
        />
      )}
      {picker?.kind === 'move' && ms()[0] && (
        <FolderPicker
          accountId={accountId}
          account={ms()[0].account}
          anchor={picker.anchor}
          title={t('list.moveToTitle')}
          exclude={ms()[0].folder}
          onClose={() => setPicker(null)}
          onPick={(f) => void moveMessages(accountId, ms(), f)}
        />
      )}
      {picker?.kind === 'label' && (
        <LabelPicker
          accountId={accountId}
          anchor={picker.anchor}
          messages={ms()}
          onClose={() => setPicker(null)}
        />
      )}
      {picker?.kind === 'snooze' && (
        <SnoozePicker
          anchor={picker.anchor}
          onClose={() => setPicker(null)}
          onPick={(at) => void snoozeMessages(accountId, ms(), at)}
        />
      )}
      {moreMenu.state && (
        <Menu anchor={moreMenu.state.anchor} onClose={moreMenu.close}>
          <MenuItem
            icon={<CheckSquare size={18} />}
            label={t('list.selectAll')}
            hint="⌘A"
            onClick={() => {
              moreMenu.close()
              selectAll(accountId)
            }}
          />
          <MenuItem
            icon={<Mail size={18} />}
            label={t('list.group')}
            checked={grouped}
            onClick={() => {
              moreMenu.close()
              usePrefs.getState().set({ mailConversations: !grouped })
            }}
          />
          {!!state?.query && (
            <MenuItem
              icon={<BookmarkPlus size={18} />}
              label={t('list.saveSearch')}
              onClick={() => {
                moreMenu.close()
                saveSearch()
              }}
            />
          )}
        </Menu>
      )}
    </>
  )
}

function ScheduledList({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const items = useMail((s) => s.accounts[accountId]?.scheduled)
  return (
    <>
      <div className="mail-list-head">
        <div className="mail-list-title">
          <span className="mail-list-name">{t('sidebar.scheduled')}</span>
        </div>
        <p className="mail-list-note">
          {useMail.getState().accounts[accountId]?.backend === 'imap'
            ? t('scheduled.noteImap')
            : t('scheduled.noteNextcloud')}
        </p>
      </div>
      <div className="mail-list">
        {!items ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : !items.length ? (
          <div className="mail-list-none">
            <Clock size={36} strokeWidth={1.5} />
            {t('outbox.nothingWaits')}
          </div>
        ) : (
          items.map((s) => (
            <div key={s.id} className="mail-row scheduled">
              <div className="mail-row-main">
                <div className="mail-row-top">
                  <span className="mail-row-from">
                    {t('message.toList', { names: s.to.map(shortName).join(', ') || t('message.nobody') })}
                  </span>
                  <span className="mail-row-date">
                    {s.sendAt ? new Date(s.sendAt).toLocaleString(dateLocale()) : t('scheduled.notScheduled')}
                  </span>
                </div>
                <div className="mail-row-subject">{s.subject || t('message.noSubject')}</div>
                {s.error && <div className="mail-row-preview error">{s.error}</div>}
                {!s.error && s.waiting && (
                  <div className="mail-row-preview error">
                    {s.retryAt
                      ? t('scheduled.notSentAt', {
                          why: s.waiting,
                          time: new Date(s.retryAt).toLocaleTimeString(dateLocale(), {
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        })
                      : t('scheduled.notSentSoon', { why: s.waiting })}
                  </div>
                )}
                <div className="mail-row-buttons">
                  <button
                    className="btn btn-tertiary small"
                    onClick={() => void scheduledAction(accountId, s.id, 'send')}
                  >
                    {t('scheduled.sendNow')}
                  </button>
                  <button
                    className="btn btn-tertiary small"
                    onClick={() => void scheduledAction(accountId, s.id, 'cancel')}
                  >
                    {t('scheduled.edit')}
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  )
}

/** The keys (as shown), and what they do (by key in mail.json: keys.*) */
const SHORTCUTS = [
  ['J / K, ↓ / ↑', 'next'],
  ['Shift + ↓ / ↑', 'selectMore'],
  ['C', 'compose'],
  ['R / A / F', 'reply'],
  ['L', 'replyList'],
  ['E / # / !', 'archive'],
  ['S / U', 'star'],
  ['X', 'select'],
  ['⌘/Ctrl + A', 'selectAll'],
  ['Z', 'undo'],
  ['/', 'search'],
  [null, 'goTo'],
  ['⌘/Ctrl + Enter', 'send'],
  ['⌘/Ctrl + Shift + D', 'sidebar'],
  ['Esc', 'clear']
] as const

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('mail')
  return (
    <Modal title={t('keys.title')} onClose={onClose}>
      <table className="mail-keys">
        <tbody>
          {SHORTCUTS.map(([k, v]) => (
            <tr key={v}>
              <td>
                <kbd>{k ?? t('keys.goToKeys')}</kbd>
              </td>
              <td>{t(`keys.${v}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
