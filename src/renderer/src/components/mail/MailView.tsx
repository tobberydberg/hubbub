import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode
} from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  AtSign,
  CalendarDays,
  Copy,
  Archive,
  BookmarkPlus,
  CheckSquare,
  Clock,
  Crown,
  Filter,
  FolderInput,
  Inbox,
  ListFilter,
  Mail,
  MailOpen,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  X,
  PanelRight,
  PanelBottom,
  PanelTopClose
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailFolderRole, MailSummary } from '@shared/mail'
import { mailAccountLabel } from '@renderer/lib/mail-accounts'
import { shortName } from '@renderer/lib/mail-compose'
import { folderName, roleName } from '@renderer/lib/mail-folders'
import { mailKey, newestOf, pickedOr, type Conversation } from '@renderer/lib/mail-threads'
import { mutedThreadOf } from '@renderer/lib/mail-mute'
import { setApp, useApp } from '@renderer/store/app'
import { placeKey, useMail } from '@renderer/store/mail'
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
  setListFilters,
  setListOrder,
  selectedMessages,
  selectRow,
  setJunk,
  setSeen,
  setStarred,
  showInConversation,
  shownRole,
  unifiedShown,
  newMessage,
  snoozeMessages,
  step,
  toggleUnfolded,
  undoLast,
  moveMessages
} from '@renderer/sync/mail'
import { useMailAccountNames } from '@renderer/sync/mail-accounts'
import { openMessageWindow, openSelected, selectOnly, stepSelect } from '@renderer/sync/mail-window'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { copyText } from '@renderer/sync/actions'
import { useFeature } from '@renderer/sync/features'
import { Modal } from '../common/Modal'
import { KeptSearchNote, OfflineNotice } from '../common/PendingChanges'
import { OutboxList, OutboxReader } from './Outbox'
import {
  Menu,
  MenuItem,
  MenuSeparator,
  MenuTitle,
  anchorFrom,
  useMenuState,
  type Anchor
} from '../common/Menu'
import { LIST_FILTERS, cleanFilters, type MailListFilter } from '@renderer/lib/mail-list-view'
import { MailComposer } from './MailComposer'
import { ComposeBars } from './ComposeBars'
import { MsSignInAgainBanner } from './MsSignInAgain'
import { DiscussInChat } from './DiscussInChat'
import { isVip, useVip } from '@renderer/sync/vip'
import { KeyLookupDialog } from './KeyLookup'
import { ruleSenders, sendersToRule } from '@renderer/sync/mail-rules'
import { FolderPicker, LabelPicker, MessageMenu, SnoozePicker } from './MailMenus'
import { MailReader } from './MailReader'
import { ConversationLines, ConversationRow } from './MailRow'
import { PullIndicator, usePullToRefresh } from './PullToRefresh'
import { dateLocale } from '@renderer/lib/locale'

// Mail: the messages of the folder (or search) on the left, newest first and grouped into conversations,
// and the conversation open on the right. Click to open, Cmd/Ctrl-click and Shift-click to select more;
// the toolbar acts on the selection. Most things have a key (press ? for them).

const typing = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null
  return (
    !!e &&
    (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable)
  )
}

/** Where the message can show, with the icon the list's menu gives each */
const READER_PLACES = [
  ['right', PanelRight],
  ['below', PanelBottom],
  ['off', PanelTopClose]
] as const

const GO: Record<string, MailFolderRole> = { i: 'inbox', s: 'sent', d: 'drafts', a: 'archive', t: 'trash' }

export function MailView({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const state = useMail((s) => s.accounts[accountId])
  const compose = useMail((s) => s.compose)
  const source = useMail((s) => s.source)
  const shown = useFeature(accountId, 'mail')
  const kind = usePrefs((s) => s.mailInvitationSource[accountId] ?? 'nextcloud')
  const listWidth = usePrefs((s) => s.mailListWidth)
  const listHeight = usePrefs((s) => s.mailListHeight)
  // Where the message shows: right of the list, below it, or in a window of its own
  const readerPlace = usePrefs((s) => s.mailReaderPlace)
  const [help, setHelp] = useState(false)

  // The reader off: a conversation opened another way (a notification, a search, a link) opens in a window
  const opened = state?.open
  useEffect(() => {
    if (readerPlace !== 'off' || !opened) return
    openMessageWindow(accountId, {
      key: opened.key,
      messages: opened.messages,
      unread: 0,
      flagged: false,
      hasAttachments: false
    })
    selectOnly(accountId, opened.key)
  }, [accountId, readerPlace, opened])

  useEffect(() => {
    if (!state || state.backend !== kind) void loadMail(accountId)
  }, [accountId, state, kind])

  // All accounts switched off (or one account left) while shown: the first account's inbox instead
  const unified = usePrefs((s) => s.mailUnified[accountId])
  const accountCount = state?.accounts?.length ?? 0
  // (or accounts left out of it)
  const unifiedSkip = usePrefs((s) => s.mailUnifiedSkip[accountId])
  const addedList = usePrefs((s) => s.mailAdded)
  useEffect(() => leaveUnified(accountId), [accountId, unified, accountCount, unifiedSkip, addedList])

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
      // The reader off: J and K choose a row, Enter opens it in its window
      const off = usePrefs.getState().mailReaderPlace === 'off'
      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          handled()
          if (off && !e.shiftKey) return stepSelect(accountId, 1)
          return step(accountId, 1, e.shiftKey)
        case 'k':
        case 'ArrowUp':
          handled()
          if (off && !e.shiftKey) return stepSelect(accountId, -1)
          return step(accountId, -1, e.shiftKey)
        case 'Enter': {
          // On the list (not on a button): the row chosen opens in its window
          const on = e.target as Element | null
          if (!off || (on !== document.body && !on?.classList?.contains('mail-list'))) return
          handled()
          return openSelected(accountId)
        }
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
          // The open conversation chosen: the one mail picked from its lines, when one was
          const st = useMail.getState().accounts[accountId]
          const only = st?.open && st.selected.length === 1 && st.selected[0] === st.open.key
          const ms = only ? pickedOr(st.open, sel()) : sel()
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
    <main className={`center mail-view reader-${readerPlace}${state?.open ? ' reading' : ''}`}>
      {setup || (!shown && !state?.accounts) ? (
        <MailSetup accountId={accountId} error={state?.error} />
      ) : (
        <>
          <div
            className="mail-list-pane"
            style={
              {
                ...(listWidth ? { '--mail-list-width': `${listWidth}px` } : {}),
                ...(listHeight ? { '--mail-list-height': `${listHeight}px` } : {})
              } as CSSProperties
            }
          >
            {state?.place?.kind === 'scheduled' ? (
              <ScheduledList accountId={accountId} />
            ) : state?.place?.kind === 'outbox' ? (
              <OutboxList accountId={accountId} />
            ) : (
              <MailList accountId={accountId} />
            )}
          </div>
          {readerPlace !== 'off' && (
            <>
              {readerPlace === 'below' ? <ListHeightResizer /> : <ListResizer />}
              <div className="mail-reader-pane">
                {state?.place?.kind === 'outbox' ? (
                  <OutboxReader accountId={accountId} />
                ) : (
                  <MailReader accountId={accountId} />
                )}
              </div>
            </>
          )}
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

/** Dragging the edge between the list and the message below it */
function ListHeightResizer() {
  const { t } = useTranslation('mail')
  const start = (e: MouseEvent): void => {
    e.preventDefault()
    const pane = (e.currentTarget as HTMLElement).previousElementSibling as HTMLElement | null
    const view = pane?.parentElement
    if (!pane || !view) return
    const top = pane.getBoundingClientRect().top
    const most = (): number => Math.max(120, view.getBoundingClientRect().height - 160)
    const height = (y: number): number => Math.round(Math.max(120, Math.min(most(), y - top)))
    const move = (ev: globalThis.MouseEvent): void =>
      pane.style.setProperty('--mail-list-height', `${height(ev.clientY)}px`)
    const up = (ev: globalThis.MouseEvent): void => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
      usePrefs.getState().set({ mailListHeight: height(ev.clientY) })
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }
  return <div className="mail-resizer mail-resizer-row" onMouseDown={start} title={t('layout.dragHeight')} />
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

const FILTER_ICONS: Record<MailListFilter, ReactNode> = {
  unread: <MailOpen size={18} />,
  starred: <Star size={18} />,
  toMe: <AtSign size={18} />,
  files: <Paperclip size={18} />,
  invitations: <CalendarDays size={18} />
}

function MailList({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const state = useMail((s) => s.accounts[accountId])
  const grouped = usePrefs((s) => s.mailConversations)
  const unreadStyle = usePrefs((s) => s.mailUnreadStyle)
  const [query, setQuery] = useState(state?.query ?? '')
  // The messages the menu's for; the one what's done with one message uses (a conversation's newest); and
  // the conversation, for a mail of an unfolded one
  const rowMenu = useMenuState<{
    messages: MailSummary[]
    single?: MailSummary
    conversation?: MailSummary[]
  }>()
  const [picker, setPicker] = useState<{ kind: 'move' | 'label' | 'snooze'; anchor: Anchor } | null>(null)
  const moreMenu = useMenuState()
  const filterMenu = useMenuState()
  const readerPlace = usePrefs((s) => s.mailReaderPlace)
  const order = usePrefs((s) => s.mailListOrder)
  // Kept per folder, also across restarts
  const filterKey = placeKey(state?.place ?? null, '')
  const storedFilters = usePrefs((s) => s.mailListFilters[accountId]?.[filterKey])
  const filters = useMemo(() => cleanFilters(storedFilters), [storedFilters])
  const toggleFilter = (f: MailListFilter): void =>
    void setListFilters(accountId, filters.includes(f) ? filters.filter((x) => x !== f) : [...filters, f])
  const list = state?.list
  const [vipOnly, setVipOnly] = useState(false)
  const vips = useVip((st) => st.accounts[accountId])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => listRows(accountId), [accountId, list, grouped, order])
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
  // A list that doesn't fill the view (a filter let few through) reads on, through the whole folder
  const listEl = useRef<HTMLDivElement>(null)
  const more = !!list?.next && !list.loading
  const shownCount = list?.messages.length ?? 0
  useEffect(() => {
    const el = listEl.current
    if (more && el && el.scrollHeight <= el.clientHeight + 300) void loadList(accountId, true)
  }, [accountId, more, shownCount, list?.next])
  // At the top, keep scrolling up: Mail looks for new mail
  const pull = usePullToRefresh(listEl, () => refreshMail(accountId))

  const readerOff = usePrefs((s) => s.mailReaderPlace === 'off')
  const muted = usePrefs((s) => s.mailMuted[accountId])
  const click = (e: MouseEvent, c: Conversation): void => {
    // The second click of a double-click (which opens it in a window) changes nothing here
    if (e.detail > 1) return
    if (e.shiftKey) selectRow(accountId, c.key, 'range')
    else if (e.metaKey || e.ctrlKey) selectRow(accountId, c.key, 'toggle')
    // The reader off: it opens in a window of its own
    else if (readerOff) {
      selectOnly(accountId, c.key)
      openMessageWindow(accountId, c)
    }
    // The open conversation again: its lines fold away (or unfold)
    else if (state?.open?.key === c.key && usePrefs.getState().mailUnfold) toggleUnfolded(accountId)
    else selectRow(accountId, c.key, 'open')
  }

  const contextMenu = (e: MouseEvent, c: Conversation): void => {
    e.preventDefault()
    if (!selected.has(c.key)) selectRow(accountId, c.key, 'open')
    const messages = selectedMessages(accountId)
    // One conversation: replying, forwarding and the like use its newest message, as the reader does
    const one = useMail.getState().accounts[accountId]?.selected.length === 1
    rowMenu.open(
      { x: e.clientX, y: e.clientY },
      { messages, ...(one ? { single: newestOf(messages), conversation: messages } : {}) }
    )
  }
  // A mail in the unfolded conversation: the menu for that mail alone
  const lineMenu = (e: MouseEvent, m: MailSummary): void => {
    e.preventDefault()
    const open = useMail.getState().accounts[accountId]?.open
    if (open?.shown !== mailKey(m)) showInConversation(accountId, m)
    rowMenu.open({ x: e.clientX, y: e.clientY }, { messages: [m], conversation: open?.messages })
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
          {filters.length > 0 && (
            <span className="mail-filter-chips">
              {filters.map((f) => (
                <button
                  key={f}
                  className="mail-filter-chip"
                  title={t('listUx.filter.remove', { filter: t(`listUx.filter.${f}`) })}
                  onClick={() => toggleFilter(f)}
                >
                  {t(`listUx.filter.${f}`)}
                  <X size={12} />
                </button>
              ))}
            </span>
          )}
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
              className={`icon-btn mail-filter-btn${filters.length ? ' on' : ''}`}
              title={filters.length ? t('listUx.filter.buttonOn') : t('listUx.filter.button')}
              aria-haspopup="menu"
              onClick={(e) => filterMenu.open(anchorFrom(e.currentTarget, 'right'), true)}
            >
              <ListFilter size={16} />
            </button>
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
      <MsSignInAgainBanner accountId={accountId} />
      <div
        ref={listEl}
        className={`mail-list unread-${unreadStyle}${many ? ' choosing' : ''}`}
        onScroll={scroll}
        role="listbox"
        aria-multiselectable="true"
        tabIndex={0}
        aria-activedescendant={state?.open ? `mail-row-${encodeURIComponent(state.open.key)}` : undefined}
      >
        <PullIndicator phase={pull} />
        {list?.error && <div className="mail-list-error">{list.error}</div>}
        {!list || (list.loading && !list.messages.length) ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : !rows.length ? (
          <div className="mail-list-none">
            <Inbox size={36} strokeWidth={1.5} />
            {state?.query ? t('list.noMatch') : filters.length ? t('listUx.filter.none') : t('list.empty')}
          </div>
        ) : (
          rows.map((c) => (
            <Fragment key={c.key}>
              <ConversationRow
                accountId={accountId}
                c={c}
                selected={selected.has(c.key)}
                open={state?.open?.key === c.key}
                toRecipients={toRecipients}
                snoozedUntil={state?.snoozed[c.key]}
                account={
                  unified
                    ? {
                        label: mailAccountLabel(
                          names,
                          accountOf(c.messages[0].account),
                          c.messages[0].account
                        ),
                        email: emailOf(c.messages[0].account)
                      }
                    : undefined
                }
                onClick={(e) => click(e, c)}
                onContextMenu={(e) => contextMenu(e, c)}
                muted={c.messages.some((m) => !!mutedThreadOf(muted?.[m.account], m))}
                onDoubleClick={(e) => {
                  if (e.shiftKey || e.metaKey || e.ctrlKey) return
                  openMessageWindow(accountId, c)
                }}
              />
              {state?.open?.key === c.key && state.open.unfolded && (
                <ConversationLines accountId={accountId} onContextMenu={lineMenu} />
              )}
            </Fragment>
          ))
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
          messages={rowMenu.state.data.messages}
          single={rowMenu.state.data.single}
          conversation={rowMenu.state.data.conversation}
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
      {filterMenu.state && (
        <Menu anchor={filterMenu.state.anchor} onClose={filterMenu.close}>
          <MenuTitle>{t('listUx.filter.showOnly')}</MenuTitle>
          {LIST_FILTERS.map((f) => (
            <MenuItem
              key={f}
              icon={FILTER_ICONS[f]}
              label={t(`listUx.filter.${f}`)}
              checked={filters.includes(f)}
              onClick={() => {
                filterMenu.close()
                toggleFilter(f)
              }}
            />
          ))}
          <MenuSeparator />
          <MenuTitle>{t('listUx.order.title')}</MenuTitle>
          <MenuItem
            icon={<ArrowDownWideNarrow size={18} />}
            label={t('listUx.order.newest')}
            checked={order === 'newest'}
            onClick={() => {
              filterMenu.close()
              if (order !== 'newest') void setListOrder(accountId, 'newest')
            }}
          />
          <MenuItem
            icon={<ArrowUpNarrowWide size={18} />}
            label={t('listUx.order.oldest')}
            checked={order === 'oldest'}
            onClick={() => {
              filterMenu.close()
              if (order !== 'oldest') void setListOrder(accountId, 'oldest')
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<Mail size={18} />}
            label={t('list.group')}
            checked={grouped}
            onClick={() => {
              filterMenu.close()
              usePrefs.getState().set({ mailConversations: !grouped })
            }}
          />
        </Menu>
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
          <MenuSeparator />
          <MenuTitle>{t('layout.title')}</MenuTitle>
          {READER_PLACES.map(([place, Icon]) => (
            <MenuItem
              key={place}
              icon={<Icon size={18} />}
              label={t(`layout.${place}`)}
              checked={readerPlace === place}
              onClick={() => {
                moreMenu.close()
                usePrefs.getState().set({ mailReaderPlace: place })
              }}
            />
          ))}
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
