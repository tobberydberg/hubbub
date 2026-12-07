import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import {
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
import type { MailFolderRole, MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { shortName } from '@renderer/lib/mail-compose'
import { folderName, labelName } from '@renderer/lib/mail-folders'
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
  newMessage,
  snoozeMessages,
  step,
  undoLast,
  moveMessages
} from '@renderer/sync/mail'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { useFeature } from '@renderer/sync/features'
import { Modal } from '../common/Modal'
import { KeptSearchNote, OfflineNotice } from '../common/PendingChanges'
import { OutboxList, OutboxReader } from './Outbox'
import { Menu, MenuItem, anchorFrom, useMenuState, type Anchor } from '../common/Menu'
import { MailComposer } from './MailComposer'
import { DiscussInChat } from './DiscussInChat'
import { VipBadge } from '../common/VipStar'
import { startDrag } from '@renderer/lib/drag'
import { isVip, useVip } from '@renderer/sync/vip'
import { KeyLookupDialog } from './KeyLookup'
import { ruleSenders, sendersToRule } from '@renderer/sync/mail-rules'
import { FolderPicker, LabelPicker, MessageMenu, SnoozePicker } from './MailMenus'
import { MailReader } from './MailReader'
import { MAIL_DRAG } from './MailSidebar'

// Mail: the messages of the folder (or search) on the left, newest first and grouped into conversations,
// and the conversation open on the right. Click to open, Cmd/Ctrl-click and Shift-click to select more;
// the toolbar acts on the selection. Most things have a key (press ? for them).

const when = (ms: number): string => {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (now.getTime() - ms < 6 * 86_400_000) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, {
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

  // Keys, while Mail shows and nothing is being typed
  const go = useRef<number>(0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (useApp.getState().modal || useMail.getState().compose?.minimized === false) return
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
      <KeyLookupDialog />
      <DiscussInChat />
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {source && (
        <Modal
          title={`Source of “${source.subject || 'the message'}”`}
          size="large"
          onClose={() => useMail.setState((s) => void (s.source = null))}
        >
          <pre className="mail-source">
            {source.text.length > 2_000_000 ? `${source.text.slice(0, 2_000_000)}\n…` : source.text}
          </pre>
        </Modal>
      )}
    </main>
  )
}

/** Dragging the edge between the list and the reader */
function ListResizer() {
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
  return <div className="mail-resizer" onMouseDown={start} title="Drag to change the width" />
}

function MailSetup({ accountId, error }: { accountId: string; error?: string }) {
  const kind = sourceOf(accountId)
  return (
    <div className="empty-state mail-setup">
      <Mail size={56} strokeWidth={1.5} />
      <h2>Mail</h2>
      <p>
        Read and write your mail in Hubbub, through Nextcloud Mail on your server or straight from your mail
        server (IMAP and SMTP). Choose which in Settings → Accounts.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="mail-setup-actions">
        <button
          className="btn btn-primary"
          onClick={() => setApp({ modal: { type: 'settings', tab: 'accounts', section: 'mail-accounts' } })}
        >
          <Settings size={16} /> Set up mail
        </button>
        <button className="btn btn-tertiary" onClick={() => void loadMail(accountId)}>
          <RefreshCw size={16} /> Try again
        </button>
      </div>
      <p className="mail-setup-note">Now: {kind === 'imap' ? 'your mail server (IMAP)' : 'Nextcloud Mail'}</p>
    </div>
  )
}

const SENT_ROLES = new Set(['sent', 'drafts'])

function MailList({ accountId }: { accountId: string }) {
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
  const name = folder ? folderName(folder) : ''
  const selected = new Set(state?.selected ?? [])
  const many = (state?.selected.length ?? 0) > 1
  const toRecipients = !!folder?.role && SENT_ROLES.has(folder.role)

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
        title: 'Save this search',
        placeholder: 'Name',
        confirmLabel: 'Save',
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
          <span className="mail-list-name">{state?.query ? 'Search' : name}</span>
          {state?.query && <span className="mail-list-in">in {name}</span>}
          <span className="mail-list-actions">
            {!!vips?.emails.length && (
              <button
                className={`icon-btn${vipOnly ? ' active' : ''}`}
                title={vipOnly ? 'Show all mail' : 'Only mail from VIPs (of what’s shown here)'}
                aria-pressed={vipOnly}
                onClick={() => setVipOnly(!vipOnly)}
              >
                <Crown size={16} />
              </button>
            )}
            <button
              className="icon-btn"
              title="Look for new mail"
              onClick={() => void refreshMail(accountId)}
              disabled={list?.loading}
            >
              <RefreshCw size={16} className={list?.loading ? 'spin' : undefined} />
            </button>
            <button
              className="icon-btn"
              title="More"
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
            placeholder={`Search ${name || 'mail'}  (from: subject: is:unread …)`}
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
              title="Clear"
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
          <span className="mail-selection-count">{state?.selected.length} selected</span>
          <button
            className="icon-btn"
            title="Mark as read or unread (U)"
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
            title="Star (S)"
            onClick={() => void setStarred(accountId, ms(), !ms().every((m) => m.flagged))}
          >
            <Star size={16} />
          </button>
          <button className="icon-btn" title="Archive (E)" onClick={() => void archive(accountId, ms())}>
            <Archive size={16} />
          </button>
          <button
            className="icon-btn"
            title="Move to…"
            onClick={(e) => setPicker({ kind: 'move', anchor: anchorFrom(e.currentTarget) })}
          >
            <FolderInput size={16} />
          </button>
          <button
            className="icon-btn"
            title="Labels…"
            onClick={(e) => setPicker({ kind: 'label', anchor: anchorFrom(e.currentTarget) })}
          >
            <Tag size={16} />
          </button>
          <button
            className="icon-btn"
            title="Snooze…"
            onClick={(e) => setPicker({ kind: 'snooze', anchor: anchorFrom(e.currentTarget) })}
          >
            <Clock size={16} />
          </button>
          {ruleSenders(accountId, ms()).length > 0 && (
            <button
              className="icon-btn"
              title="Add senders to a mail rule…"
              onClick={() => sendersToRule(accountId, ms())}
            >
              <Filter size={16} />
            </button>
          )}
          <button
            className="icon-btn"
            title="Delete (#)"
            onClick={() => void deleteMessages(accountId, ms())}
          >
            <Trash2 size={16} />
          </button>
          <button
            className="icon-btn"
            title="Clear the selection (Esc)"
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
            {state?.query ? 'Nothing matches the search' : 'No messages here'}
          </div>
        ) : (
          rows.map((c) => {
            const top = c.messages[0]
            const people = toRecipients
              ? `To: ${[...top.to, ...top.cc].map(shortName).join(', ')}`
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
                  title="Select"
                />
                <div className="mail-row-main">
                  <div className="mail-row-top">
                    <span className="mail-row-from">
                      {top.draft && <span className="mail-draft-tag">Draft</span>}
                      {people || '(nobody)'}
                    </span>
                    <VipBadge accountId={accountId} email={top.from[0]?.email} />
                    {c.messages.length > 1 && <span className="mail-row-count">{c.messages.length}</span>}
                    {top.encrypted && (
                      <span title="Encrypted">
                        <Lock size={12} className="mail-row-icon" />
                      </span>
                    )}
                    {c.hasAttachments && <Paperclip size={13} className="mail-row-icon" />}
                    {top.answered && <Send size={12} className="mail-row-icon" />}
                    <span className="mail-row-date" title={new Date(top.date).toLocaleString()}>
                      {snoozedUntil ? `Back ${when(snoozedUntil)}` : when(top.date)}
                    </span>
                  </div>
                  <div className="mail-row-subject">
                    {top.subject || '(no subject)'}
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
                  title={c.flagged ? 'Unstar' : 'Star'}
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
          title="Move to"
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
            label="Select all"
            hint="⌘A"
            onClick={() => {
              moreMenu.close()
              selectAll(accountId)
            }}
          />
          <MenuItem
            icon={<Mail size={18} />}
            label="Group into conversations"
            checked={grouped}
            onClick={() => {
              moreMenu.close()
              usePrefs.getState().set({ mailConversations: !grouped })
            }}
          />
          {!!state?.query && (
            <MenuItem
              icon={<BookmarkPlus size={18} />}
              label="Save this search…"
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
  const items = useMail((s) => s.accounts[accountId]?.scheduled)
  return (
    <>
      <div className="mail-list-head">
        <div className="mail-list-title">
          <span className="mail-list-name">Scheduled</span>
        </div>
        <p className="mail-list-note">
          {useMail.getState().accounts[accountId]?.backend === 'imap'
            ? 'Messages wait on this computer and are sent at their time while Hubbub runs.'
            : 'Messages wait in Nextcloud Mail and are sent at their time, also while Hubbub is closed.'}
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
            Nothing waits to be sent
          </div>
        ) : (
          items.map((s) => (
            <div key={s.id} className="mail-row scheduled">
              <div className="mail-row-main">
                <div className="mail-row-top">
                  <span className="mail-row-from">To: {s.to.map(shortName).join(', ') || '(nobody)'}</span>
                  <span className="mail-row-date">
                    {s.sendAt ? new Date(s.sendAt).toLocaleString() : 'Not scheduled'}
                  </span>
                </div>
                <div className="mail-row-subject">{s.subject || '(no subject)'}</div>
                {s.error && <div className="mail-row-preview error">{s.error}</div>}
                {!s.error && s.waiting && (
                  <div className="mail-row-preview error">
                    Not sent yet: {s.waiting}. Hubbub tries again
                    {s.retryAt
                      ? ` at ${new Date(s.retryAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
                      : ' soon'}
                    .
                  </div>
                )}
                <div className="mail-row-buttons">
                  <button
                    className="btn btn-tertiary small"
                    onClick={() => void scheduledAction(accountId, s.id, 'send')}
                  >
                    Send now
                  </button>
                  <button
                    className="btn btn-tertiary small"
                    onClick={() => void scheduledAction(accountId, s.id, 'cancel')}
                  >
                    Edit (don’t send)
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

const SHORTCUTS: [string, string][] = [
  ['J / K, ↓ / ↑', 'Next / previous conversation'],
  ['Shift + ↓ / ↑', 'Select more'],
  ['C', 'Write a new message'],
  ['R / A / F', 'Reply / reply all / forward'],
  ['L', 'Reply to the mailing list'],
  ['E / # / !', 'Archive / delete / report as junk'],
  ['S / U', 'Star / mark as unread'],
  ['X', 'Select or deselect'],
  ['⌘/Ctrl + A', 'Select all loaded'],
  ['Z', 'Undo the last move or delete'],
  ['/', 'Search'],
  ['G then I, S, D, A, T', 'Go to Inbox, Sent, Drafts, Archive, Trash'],
  ['⌘/Ctrl + Enter', 'Send (while writing)'],
  ['⌘/Ctrl + Shift + D', 'Show or hide the folders (the sidebar)'],
  ['Esc', 'Clear the selection']
]

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Mail’s keys" onClose={onClose}>
      <table className="mail-keys">
        <tbody>
          {SHORTCUTS.map(([k, v]) => (
            <tr key={k}>
              <td>
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
