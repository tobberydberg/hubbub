import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { serverHasTalk } from '@renderer/lib/server-parts'
import { useTranslation } from 'react-i18next'
import { Check, Download, Globe, Lock, Search, X, ZoomIn, ZoomOut } from 'lucide-react'
import { RoomType, type Room, type SearchProvider, type UnifiedSearchEntry } from '@shared/talk-types'
import { entryUrl, searchIn, searchProviders } from '@renderer/sync/search'
import { openLink } from '@renderer/sync/notifications'
import { talk } from '@renderer/api/talk'
import { formatEventTime, isMeeting, sortMeetings } from '@renderer/lib/events'
import { rankPeople, type Person } from '@renderer/lib/people'
import { chatRooms, setApp, useActiveAccount, useApp, type ModalState } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  createCategory,
  createChannel,
  callPeople,
  joinListedRoom,
  jumpToMessage,
  openConversationWith,
  openDirectMessage,
  openRoom,
  removeAccount,
  renameCategory,
  selectAccount,
  updateAccountInfo
} from '@renderer/sync/actions'
import { getSync, roomMentionCount } from '@renderer/sync/engine'
import { cachedPeople, loadDirectory, usePeopleSearch } from '@renderer/sync/people'
import { leftVisited, reopenByLink } from '@renderer/sync/visited'
import { Avatar } from '../common/Avatar'
import { ColorPicker } from '../common/ColorPicker'
import { Modal } from '../common/Modal'
import { RoomIcon } from '../sidebar/Sidebar'
import { CertificateDetails } from '../common/Certificate'
import { AddServerModal } from './AddServerModal'
import { SettingsModal } from './SettingsModal'
import { fromLocalInput, toLocalInput } from '@renderer/lib/time'
import { MeetingModal } from './MeetingModal'
import { CallSetupModal } from './CallSetupModal'
import { EventDialog } from '../calendar/EventDialog'
import { ForwardInviteDialog } from '../calendar/ForwardInvite'
import { PollModal } from './PollModal'
import { StatusModal } from './StatusModal'
import { CalendarIoDialog } from '../calendar/CalendarIoDialog'
import { CalendarSourceDialog } from '../calendar/CalendarSourceDialog'
import { FilesPickerModal } from './FilesPicker'
import { OutOfOfficeModal } from './OutOfOfficeModal'
import { ForwardModal, PickConversationModal } from './ForwardModal'
import { AskNameModal, PickFolderModal } from '../files/FileModals'
import { SendersToRuleModal } from '../mail/SendersToRule'
import { ShortcutModal } from '../sidebar/ShortcutModal'

const close = (): void => setApp({ modal: null })

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The dialog open: in the main window, or (`inWindow`, a message's id) in that message's own window */
export function ModalHost({ inWindow }: { inWindow?: string }) {
  const modal = useApp((s) => s.modal)
  if (!modal || modal.window !== inWindow) return null
  switch (modal.type) {
    case 'add-server':
      return <AddServerModal onClose={close} serverUrl={modal.serverUrl} />
    case 'certificate':
      return <CertificateModal modal={modal} />
    case 'settings':
      return <SettingsModal onClose={close} initialTab={modal.tab} initialSection={modal.section} />
    case 'status':
      return <StatusModal accountId={modal.accountId} />
    case 'calendar-io':
      return <CalendarIoDialog accountId={modal.accountId} mode={modal.mode} file={modal.file} />
    case 'calendar-source':
      return (
        <CalendarSourceDialog
          key={`${modal.accountId}:${modal.sourceId ?? 'new'}`}
          accountId={modal.accountId}
          sourceId={modal.sourceId}
        />
      )
    case 'out-of-office':
      return <OutOfOfficeModal accountId={modal.accountId} />
    case 'forward':
      return <ForwardModal accountId={modal.accountId} token={modal.token} messageId={modal.messageId} />
    case 'pick-conversation':
      return (
        <PickConversationModal
          accountId={modal.accountId}
          title={modal.title}
          placeholder={modal.placeholder}
          onPick={modal.onPick}
        />
      )
    case 'pick-files':
      return (
        <FilesPickerModal
          accountId={modal.accountId}
          token=""
          pick={{ title: modal.title, confirmLabel: modal.confirmLabel, onPick: modal.onPick }}
        />
      )
    case 'files-picker':
      return (
        <FilesPickerModal
          accountId={modal.accountId}
          token={modal.token}
          threadId={modal.threadId}
          draftKey={modal.draftKey}
        />
      )
    case 'server-settings':
      return <ServerSettingsModal accountId={modal.accountId} />
    case 'switcher':
      return <ChannelSwitcher />
    case 'new-conversation':
      return modal.kind === 'channel' ? <NewChannelModal /> : <PeopleModal kind={modal.kind} />
    case 'browse':
      return <BrowseChannelsModal />
    case 'category-name':
      return <CategoryNameModal modal={modal} />
    case 'confirm':
      return <ConfirmModal modal={modal} />
    case 'image':
      return <ImageViewer modal={modal} />
    case 'ask-name':
      return <AskNameModal modal={modal} />
    case 'pick-folder':
      return <PickFolderModal modal={modal} />
    case 'shortcut':
      return <ShortcutModal modal={modal} />
    case 'senders-to-rule':
      return <SendersToRuleModal modal={modal} />
    case 'choose':
      return <ChooseModal modal={modal} />
    case 'pick-time':
      return <PickTimeModal modal={modal} />
    case 'poll':
      return <PollModal modal={modal} />
    case 'meeting':
      return <MeetingModal modal={modal} />
    case 'call-setup':
      return <CallSetupModal modal={modal} />
    case 'event-edit':
      return <EventDialog modal={modal} />
    case 'event-forward':
      return <ForwardInviteDialog accountId={modal.accountId} eventId={modal.eventId} />
  }
}

// --- Channel switcher (Ctrl/Cmd+K) ---------------------------------------------

type SwitcherFilter = 'all' | 'unread' | 'meetings'
/** In the order Tab goes through them; named in modals:switcher.filters.<id> */
const FILTERS: SwitcherFilter[] = ['all', 'unread', 'meetings']

type SwitcherItem =
  | { kind: 'room'; accountId: string; label: string; color: string; room: Room }
  | { kind: 'person'; accountId: string; label: string; color: string; person: Person }
  /** A conversation joined through its link and left: Talk took it off the list, it can be opened again */
  | { kind: 'visited'; accountId: string; label: string; color: string; room: Room }
  /** Found by Nextcloud's search (files, mails, messages, …), when Cmd+K is set to search there too */
  | {
      kind: 'found'
      accountId: string
      label: string
      color: string
      provider: string
      providerName: string
      entry: UnifiedSearchEntry
    }

/** The existing one-to-one conversation with a user, if any. */
function dmRoomFor(rooms: Record<string, Room>, userId: string): Room | undefined {
  return Object.values(rooms).find((r) => r.type === RoomType.OneToOne && r.name === userId)
}

function ChannelSwitcher() {
  const { t } = useTranslation(['modals', 'common'])
  const accounts = useApp((s) => s.accounts)
  const order = useApp((s) => s.accountOrder)
  const activeId = useApp((s) => s.activeAccountId)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [directoryLoaded, setDirectoryLoaded] = useState(0)
  const [filter, setFilter] = useState<SwitcherFilter>('all')
  const meetingOverrides = usePrefs((s) => s.meetingOverrides)
  const scope = usePrefs((s) => s.switcherSearch)
  const [found, setFound] = useState<SwitcherItem[]>([])
  const multi = order.length > 1

  // What else Cmd+K searches (Settings → Search), on the active server, after a short pause
  const scopeKey = scope.join(',')
  useEffect(() => {
    const q = query.trim()
    const a = activeId ? accounts[activeId] : undefined
    if (!a || q.length < 2 || !scopeKey || filter !== 'all') {
      setFound([])
      return
    }
    let current = true
    const timer = setTimeout(() => {
      void Promise.all([
        searchProviders(a.info.id).catch(() => []),
        ...scopeKey.split(',').map((p) =>
          searchIn(a.info.id, p, { term: q, limit: 5 })
            .then((r) => ({ provider: p, entries: r.entries }))
            .catch(() => ({ provider: p, entries: [] }))
        )
      ]).then(([providers, ...results]) => {
        if (!current) return
        const names = Object.fromEntries((providers as SearchProvider[]).map((p) => [p.id, p.name]))
        setFound(
          (results as { provider: string; entries: UnifiedSearchEntry[] }[]).flatMap(
            ({ provider, entries }) =>
              entries.map((entry) => ({
                kind: 'found' as const,
                accountId: a.info.id,
                label: a.info.label,
                color: a.info.color,
                provider,
                providerName: names[provider] ?? provider,
                entry
              }))
          )
        )
      })
    }, 350)
    return () => {
      current = false
      clearTimeout(timer)
    }
    // accounts changes often; only who is active matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, activeId, scopeKey, filter])

  useEffect(() => {
    if (activeId)
      void loadDirectory(activeId)
        .then(() => setDirectoryLoaded(Date.now()))
        .catch(() => undefined)
  }, [activeId])

  const base = useMemo((): SwitcherItem[] => {
    const all = order.flatMap((id) => {
      const a = accounts[id]
      return a
        ? chatRooms(a)
            // Archived conversations only when searched for
            .filter((r) => !r.isArchived || !!query.trim())
            .filter((r) =>
              filter === 'meetings'
                ? isMeeting(r, meetingOverrides[id])
                : filter === 'unread'
                  ? r.unreadMessages > 0
                  : true
            )
            .map((room) => ({
              kind: 'room' as const,
              accountId: id,
              label: a.info.label,
              color: a.info.color,
              room
            }))
        : []
    })
    const q = query.trim().toLowerCase()
    if (!q && filter === 'meetings') {
      const sorted = sortMeetings(all.map((i) => i.room))
      return all.sort((x, y) => sorted.indexOf(x.room) - sorted.indexOf(y.room)).slice(0, 100)
    }
    if (!q) {
      return all
        .sort(
          (x, y) =>
            Number(y.room.unreadMessages > 0) - Number(x.room.unreadMessages > 0) ||
            y.room.lastActivity - x.room.lastActivity
        )
        .slice(0, 30)
    }
    const score = (r: Room): number => {
      const n = r.displayName.toLowerCase()
      if (n.startsWith(q)) return 0
      if (n.split(/[\s\-_]+/).some((w) => w.startsWith(q))) return 1
      if (n.includes(q) || r.name.toLowerCase().includes(q)) return 2
      return -1
    }
    const rooms: SwitcherItem[] = all
      .map((i) => ({ i, s: score(i.room) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s || b.i.room.lastActivity - a.i.room.lastActivity)
      .slice(0, 50)
      .map((x) => x.i)
    // Like Mattermost, people without a direct message yet can be found here too
    const active = activeId ? accounts[activeId] : undefined
    const people: SwitcherItem[] =
      active && filter === 'all' && serverHasTalk(active)
        ? rankPeople(cachedPeople(active.info.id), query)
            .filter((p) => !dmRoomFor(active.rooms, p.id))
            .slice(0, 8)
            .map((person) => ({
              kind: 'person' as const,
              accountId: active.info.id,
              label: active.info.label,
              color: active.info.color,
              person
            }))
        : []
    // Conversations joined through their link that dropped off the list when you left them
    const visited: SwitcherItem[] =
      filter === 'unread'
        ? []
        : order
            .flatMap((id) => {
              const a = accounts[id]
              if (!a) return []
              return leftVisited(id)
                .map((v) => ({ ...v, unreadMessages: 0 }) as unknown as Room)
                .filter((r) => (q ? score(r) >= 0 : filter !== 'meetings' || isMeeting(r)))
                .map((room) => ({
                  kind: 'visited' as const,
                  accountId: id,
                  label: a.info.label,
                  color: a.info.color,
                  room
                }))
            })
            .slice(0, 10)
    return [...rooms, ...visited, ...people]
    // directoryLoaded re-runs the search once the people directory has arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, order, query, activeId, directoryLoaded, filter, meetingOverrides])

  const items = filter === 'all' ? [...base, ...found] : base

  useEffect(() => setIndex(0), [query, filter])

  const choose = (item: SwitcherItem | undefined): void => {
    if (!item) return
    close()
    selectAccount(item.accountId)
    if (item.kind === 'found') {
      const e = item.entry
      const token = e.attributes?.conversation
      const id = Number(e.attributes?.messageId)
      if (item.provider === 'talk-message' && token && id) void jumpToMessage(item.accountId, token, id)
      else openLink(item.accountId, entryUrl(item.accountId, e))
    } else if (item.kind === 'room') openRoom(item.accountId, item.room.token)
    else if (item.kind === 'visited')
      void reopenByLink(item.accountId, item.room.token, item.room.displayName)
    else void openDirectMessage(item.accountId, item.person.id)
  }

  return (
    <Modal title={t('switcher.title')} onClose={close}>
      <input
        className="input switcher-input"
        autoFocus
        placeholder={multi ? t('switcher.placeholderMulti') : t('switcher.placeholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIndex((i) => Math.min(i + 1, items.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            choose(items[index])
          } else if (e.key === 'Tab') {
            e.preventDefault()
            const i = FILTERS.indexOf(filter)
            setFilter(FILTERS[(i + (e.shiftKey ? FILTERS.length - 1 : 1)) % FILTERS.length])
          }
        }}
      />
      <div className="switcher-filters">
        {FILTERS.map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {t(`switcher.filters.${f}`)}
          </button>
        ))}
      </div>
      <div className="switcher-list">
        {items.map((item, i) => {
          const common = {
            className: `switcher-item${i === index ? ' selected' : ''}`,
            onMouseEnter: () => setIndex(i),
            onClick: () => choose(item),
            ref: (el: HTMLButtonElement | null) => {
              if (i === index) el?.scrollIntoView({ block: 'nearest' })
            }
          }
          const server = multi && (
            <span className="si-server">
              <i style={{ background: item.color }} />
              {item.label}
            </span>
          )
          if (item.kind === 'person') {
            return (
              <button
                key={`${item.accountId}/@${item.person.id}`}
                {...common}
                className={`${common.className} person`}
              >
                <Avatar
                  accountId={item.accountId}
                  userId={item.person.id}
                  name={item.person.name}
                  size={20}
                  status={item.person.status ?? null}
                />
                <span className="si-name">{item.person.name}</span>
                <span className="si-sub">@{item.person.id}</span>
                {server}
              </button>
            )
          }
          if (item.kind === 'found') {
            return (
              <button
                key={`${item.accountId}/found/${item.provider}/${item.entry.resourceUrl}/${i}`}
                {...common}
                className={`${common.className} found`}
              >
                <span className="si-found-icon">
                  <Search size={14} />
                </span>
                <span className="si-name">{item.entry.title}</span>
                <span className="si-sub">
                  {[item.providerName, item.entry.subline].filter(Boolean).join(' · ')}
                </span>
                {server}
              </button>
            )
          }
          if (item.kind === 'visited') {
            return (
              <button
                key={`${item.accountId}/left/${item.room.token}`}
                {...common}
                className={`${common.className} visited`}
              >
                <RoomIcon accountId={item.accountId} room={item.room} />
                <span className="si-name">{item.room.displayName}</span>
                <span className="si-sub">{t('switcher.left')}</span>
                {server}
              </button>
            )
          }
          const mentions = roomMentionCount(
            item.room,
            useApp.getState().accounts[item.accountId]?.notifications
          )
          return (
            <button key={`${item.accountId}/${item.room.token}`} {...common}>
              <RoomIcon accountId={item.accountId} room={item.room} />
              <span className={`si-name${item.room.unreadMessages ? ' unread' : ''}`}>
                {item.room.displayName}
              </span>
              {isMeeting(item.room) && <span className="si-when">{formatEventTime(item.room)}</span>}
              {mentions > 0 && (
                <span
                  className="sidebar-badge"
                  style={{ background: 'var(--button-bg)', color: 'var(--button-color)' }}
                >
                  {mentions}
                </span>
              )}
              {server}
            </button>
          )
        })}
        {!items.length && <div className="empty-state">{t('switcher.none')}</div>}
      </div>
      <div className="switcher-hint">{t('switcher.hint')}</div>
    </Modal>
  )
}

// --- New channel / direct message / browse -------------------------------------

function NewChannelModal() {
  const { t } = useTranslation(['modals', 'common'])
  const account = useActiveAccount()
  const [name, setName] = useState('')
  const [isPublic, setPublic] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!account) return null

  const create = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await createChannel(account.info.id, name, isPublic)
      close()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('newChannel.title')}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => void create()}>
            {t('newChannel.create')}
          </button>
        </>
      }
    >
      {error && <div className="error-box">{error}</div>}
      <div className="field">
        <label>{t('newChannel.name')}</label>
        <input
          className="input"
          autoFocus
          value={name}
          maxLength={255}
          placeholder={t('newChannel.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && name.trim() && void create()}
        />
      </div>
      <div className="radio-row">
        <div className={`radio-card${isPublic ? ' selected' : ''}`} onClick={() => setPublic(true)}>
          <Globe size={20} />
          <div>
            <div className="rc-title">{t('newChannel.public')}</div>
            <div className="rc-sub">{t('newChannel.publicSub')}</div>
          </div>
        </div>
        <div className={`radio-card${!isPublic ? ' selected' : ''}`} onClick={() => setPublic(false)}>
          <Lock size={20} />
          <div>
            <div className="rc-title">{t('newChannel.private')}</div>
            <div className="rc-sub">{t('newChannel.privateSub')}</div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** Pick people: one for a direct message, several for a group message, or anyone to call. */
function PeopleModal({ kind }: { kind: 'dm' | 'call' }) {
  const { t } = useTranslation(['modals', 'common'])
  const account = useActiveAccount()
  const accountId = account?.info.id
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<Person[]>([])
  const [busy, setBusy] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const { people, loading, error } = usePeopleSearch(accountId, query)
  const shown = people.filter((p) => p.id !== account?.user?.id).slice(0, 200)

  useEffect(() => setIndex(0), [query])

  if (!account || !accountId) return null
  const isSelected = (p: Person): boolean => selected.some((s) => s.id === p.id)
  const toggle = (p: Person | undefined): void => {
    if (!p) return
    setSelected((list) =>
      list.some((s) => s.id === p.id) ? list.filter((s) => s.id !== p.id) : [...list, p]
    )
    setQuery('')
  }
  const go = async (list: Person[]): Promise<void> => {
    if (!list.length || busy) return
    setBusy(true)
    try {
      const refs = list.map((p) => ({ id: p.id, name: p.name }))
      if (kind === 'call') await callPeople(accountId, refs)
      else await openConversationWith(accountId, refs)
      close()
    } catch (err) {
      setStartError(errorText(err))
      setBusy(false)
    }
  }

  const action = kind === 'call' ? t('people.call') : t('people.go')
  return (
    <Modal
      title={kind === 'call' ? t('people.callTitle') : t('people.dmTitle')}
      onClose={close}
      footer={
        <>
          <span className="people-hint">{kind === 'call' ? t('people.callHint') : t('people.dmHint')}</span>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={!selected.length || busy}
            onClick={() => void go(selected)}
          >
            {action}
          </button>
        </>
      }
    >
      {(startError || error) && <div className="error-box">{startError || error}</div>}
      <div className="people-input">
        {selected.map((p) => (
          <span key={p.id} className="people-chip">
            <Avatar accountId={accountId} userId={p.id} name={p.name} size={20} />
            {p.name}
            <button title={t('people.remove', { name: p.name })} onClick={() => toggle(p)}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          autoFocus
          placeholder={selected.length ? t('people.addMore') : t('people.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((i) => Math.min(i + 1, shown.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              // Enter picks the highlighted person; with nothing typed it goes with the selection
              if (selected.length && !query) void go(selected)
              else if (!selected.length && (e.metaKey || e.ctrlKey))
                void go(shown[index] ? [shown[index]] : [])
              else toggle(shown[index])
            } else if (e.key === 'Backspace' && !query && selected.length) {
              setSelected((list) => list.slice(0, -1))
            }
          }}
        />
      </div>
      <div className="people-count">
        {loading && !people.length
          ? t('people.loading')
          : people.length > shown.length
            ? t('people.countShowing', { count: people.length, shown: shown.length })
            : t('people.count', { count: people.length })}
        {loading && people.length > 0 && <span className="spinner small" />}
      </div>
      <div className="switcher-list people-list">
        {shown.map((u, i) => (
          <button
            key={u.id}
            className={`list-row${i === index ? ' selected' : ''}${isSelected(u) ? ' picked' : ''}`}
            onMouseEnter={() => setIndex(i)}
            onClick={() => toggle(u)}
            ref={(el) => {
              if (i === index) el?.scrollIntoView({ block: 'nearest' })
            }}
          >
            <Avatar accountId={accountId} userId={u.id} name={u.name} size={32} status={u.status ?? null} />
            <div className="lr-main">
              <div className="lr-title">{u.name}</div>
              <div className="lr-sub">
                @{u.id}
                {u.subline && u.subline !== u.id ? ` · ${u.subline}` : ''}
              </div>
            </div>
            {isSelected(u) ? (
              <Check size={18} className="lr-check" />
            ) : (
              dmRoomFor(account.rooms, u.id) && <span className="lr-hint">{t('people.directMessage')}</span>
            )}
          </button>
        ))}
        {!loading && !people.length && <div className="empty-state">{t('people.none')}</div>}
      </div>
    </Modal>
  )
}

function BrowseChannelsModal() {
  const { t } = useTranslation(['modals', 'common'])
  const account = useActiveAccount()
  const [query, setQuery] = useState('')
  const [rooms, setRooms] = useState<Room[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const accountId = account?.info.id

  useEffect(() => {
    if (!accountId) return
    const timer = setTimeout(() => {
      talk(accountId)
        .listedRooms(query)
        .then(setRooms)
        .catch((e) => setError(errorText(e)))
    }, 200)
    return () => clearTimeout(timer)
  }, [query, accountId])

  if (!account || !accountId) return null
  const join = async (token: string): Promise<void> => {
    try {
      await joinListedRoom(accountId, token)
      close()
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <Modal title={t('browse.title')} onClose={close} size="large">
      {error && <div className="error-box">{error}</div>}
      <div style={{ position: 'relative' }}>
        <input
          className="input"
          autoFocus
          placeholder={t('browse.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="switcher-list">
        {rooms === null && (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        )}
        {rooms?.map((r) => (
          <div key={r.token} className="list-row">
            <RoomIcon accountId={accountId} room={r} />
            <div className="lr-main">
              <div className="lr-title">{r.displayName}</div>
              <div className="lr-sub">{r.description || t('browse.noDescription')}</div>
            </div>
            <button className="btn btn-tertiary small" onClick={() => void join(r.token)}>
              {t('browse.join')}
            </button>
          </div>
        ))}
        {rooms?.length === 0 && (
          <div className="empty-state">
            <Search size={32} />
            {t('browse.none')}
          </div>
        )}
      </div>
    </Modal>
  )
}

// --- Small dialogs ----------------------------------------------------------------

function CategoryNameModal({ modal }: { modal: Extract<ModalState, { type: 'category-name' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const [name, setName] = useState(modal.initial ?? '')
  const rename = !!modal.categoryId
  const submit = (): void => {
    if (!name.trim()) return
    close()
    if (rename && modal.categoryId) void renameCategory(modal.accountId, modal.categoryId, name)
    else void createCategory(modal.accountId, name, modal.moveToken)
  }
  return (
    <Modal
      title={rename ? t('categoryName.renameTitle') : t('categoryName.createTitle')}
      onClose={close}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!name.trim()} onClick={submit}>
            {rename ? t('categoryName.rename') : t('common:actions.create')}
          </button>
        </>
      }
    >
      <input
        className="input"
        autoFocus
        placeholder={t('categoryName.placeholder')}
        maxLength={64}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
      />
    </Modal>
  )
}

/** One of a few choices, each a button */
function ChooseModal({ modal }: { modal: Extract<ModalState, { type: 'choose' }> }) {
  const close = (): void => setApp({ modal: null })
  return (
    <Modal title={modal.title} onClose={close}>
      {modal.body && <p className="modal-text">{modal.body}</p>}
      <div className="choose-list">
        {modal.choices.map((c, i) => (
          <button
            key={i}
            className="choose-item"
            onClick={() => {
              close()
              modal.onChoose(i)
            }}
          >
            <span className="choose-label">{c.label}</span>
            {c.sub && <span className="choose-sub">{c.sub}</span>}
          </button>
        ))}
      </div>
    </Modal>
  )
}

function PickTimeModal({ modal }: { modal: Extract<ModalState, { type: 'pick-time' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const [value, setValue] = useState(toLocalInput(modal.initial))
  const at = fromLocalInput(value)
  const valid = at !== null && at > Date.now() / 1000
  return (
    <Modal
      title={modal.title}
      onClose={close}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={!valid}
            onClick={() => {
              close()
              if (at) modal.onPick(at)
            }}
          >
            {modal.confirmLabel}
          </button>
        </>
      }
    >
      <input
        className="input"
        type="datetime-local"
        value={value}
        min={toLocalInput(Date.now() / 1000)}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
      />
      {at !== null && !valid && <p className="help">{t('pickTime.future')}</p>}
    </Modal>
  )
}

function ConfirmModal({ modal }: { modal: Extract<ModalState, { type: 'confirm' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const cancel = (): void => {
    close()
    modal.onCancel?.()
  }
  return (
    <Modal
      title={modal.title}
      onClose={cancel}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={cancel}>
            {t('common:actions.cancel')}
          </button>
          <button
            className={`btn ${modal.danger ? 'btn-danger' : 'btn-primary'}`}
            autoFocus
            onClick={() => {
              close()
              modal.onConfirm()
            }}
          >
            {modal.confirmLabel}
          </button>
        </>
      }
    >
      <p>{modal.body}</p>
    </Modal>
  )
}

const COLORS = [
  '#1c58d9',
  '#3db887',
  '#e07315',
  '#9b4dca',
  '#d24b4e',
  '#0a8a9c',
  '#c43e8a',
  '#6b7b0c',
  '#3f4350'
]

function ServerSettingsModal({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['modals', 'common'])
  const account = useApp((s) => s.accounts[accountId])
  const [label, setLabel] = useState(account?.info.label ?? '')
  const [color, setColor] = useState(account?.info.color ?? COLORS[0])
  if (!account) return null

  const save = (): void => {
    void updateAccountInfo(accountId, { label, color })
    close()
  }
  const signOut = (): void =>
    setApp({
      modal: {
        type: 'confirm',
        title: t('serverSettings.signOutTitle', { name: account.info.label }),
        body: t('serverSettings.signOutBody'),
        confirmLabel: t('serverSettings.signOut'),
        danger: true,
        onConfirm: () => void removeAccount(accountId)
      }
    })

  return (
    <Modal
      title={t('serverSettings.title')}
      onClose={close}
      size="small"
      footer={
        <>
          <button
            className="btn btn-tertiary left"
            style={{ color: 'var(--error-text-color)' }}
            onClick={signOut}
          >
            {t('serverSettings.signOut')}
          </button>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!label.trim()} onClick={save}>
            {t('common:actions.save')}
          </button>
        </>
      }
    >
      <div className="field">
        <label>{t('serverSettings.server')}</label>
        <div>{account.info.serverUrl}</div>
        <div className="help">
          {account.caps?.version
            ? t('serverSettings.signedInTalk', {
                name: account.user?.displayname ?? account.info.displayName,
                id: account.info.userId,
                version: account.caps.version
              })
            : t('serverSettings.signedIn', {
                name: account.user?.displayname ?? account.info.displayName,
                id: account.info.userId
              })}
        </div>
        {!serverHasTalk(account) && <div className="help">{t('noTalk.serverWithoutTalk')}</div>}
      </div>
      <div className="field">
        <label>{t('serverSettings.displayName')}</label>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('serverSettings.color')}</label>
        <ColorPicker colors={COLORS} value={color} onChange={setColor} />
      </div>
    </Modal>
  )
}

/** How far the image viewer zooms out and in */
const ZOOM_MIN = 0.05
const ZOOM_MAX = 8
const ZOOM_STEP = 1.25

/**
 * A picture over everything, fitted to the window. Zoom with pinch, Cmd/Ctrl + scroll, + and -, the buttons or
 * a double-click; a picture larger than the window scrolls, or drags with the mouse.
 */
function ImageViewer({ modal }: { modal: Extract<ModalState, { type: 'image' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const body = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState({ w: 0, h: 0 })
  /** null: fitted to the window */
  const [zoom, setZoom] = useState<number | null>(null)
  /** The point of the picture to keep under the pointer while zooming, in the picture's own pixels */
  const anchor = useRef<{ px: number; py: number; x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)

  const fit = natural && view.w ? Math.min(1, (view.w - 48) / natural.w, (view.h - 24) / natural.h) : 1
  const scale = zoom ?? fit
  const overflows = !!natural && (natural.w * scale > view.w - 48 || natural.h * scale > view.h - 24)

  const zoomTo = (next: number | null, at?: { x: number; y: number }): void => {
    const el = body.current
    const pic = img.current
    if (!el || !pic || !natural) return
    const r = el.getBoundingClientRect()
    const x = at?.x ?? r.left + r.width / 2
    const y = at?.y ?? r.top + r.height / 2
    const p = pic.getBoundingClientRect()
    anchor.current = { px: (x - p.left) / scale, py: (y - p.top) / scale, x, y }
    setZoom(next === null ? null : Math.min(ZOOM_MAX, Math.max(Math.min(ZOOM_MIN, fit), next)))
  }
  // For the listeners added once
  const zoomRef = useRef(zoomTo)
  zoomRef.current = zoomTo
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  // Keep the point under the pointer (or the middle) where it was
  useLayoutEffect(() => {
    const a = anchor.current
    const el = body.current
    const pic = img.current
    if (!a || !el || !pic) return
    anchor.current = null
    const p = pic.getBoundingClientRect()
    el.scrollLeft += p.left + a.px * scale - a.x
    el.scrollTop += p.top + a.py * scale - a.y
  }, [scale])

  useEffect(() => {
    const el = body.current
    if (!el) return
    const measure = (): void => setView({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // Pinch on a trackpad, or Cmd/Ctrl + scroll, zooms; plain scrolling moves around
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const delta = Math.max(-50, Math.min(50, e.deltaY))
      zoomRef.current(scaleRef.current * Math.exp(-delta * 0.01), { x: e.clientX, y: e.clientY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
      else if (e.metaKey || e.ctrlKey || e.altKey) return
      else if (e.key === '+' || e.key === '=') zoomRef.current(scaleRef.current * ZOOM_STEP)
      else if (e.key === '-') zoomRef.current(scaleRef.current / ZOOM_STEP)
      else if (e.key === '0') zoomRef.current(null)
      else if (e.key === '1') zoomRef.current(1)
      else return
      e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  /** Fitted, a double-click shows the picture at its own size (or twice a small one); zoomed, it fits again */
  const toggle = (at?: { x: number; y: number }): void => zoomTo(zoom === null ? (fit < 1 ? 1 : 2) : null, at)

  return (
    <div
      className="image-viewer"
      onClick={() => {
        if (!drag.current?.moved) close()
      }}
    >
      <header onClick={(e) => e.stopPropagation()}>
        <span className="name">{modal.name}</span>
        <button
          className="icon-btn"
          title={t('imageViewer.zoomOut')}
          onClick={() => zoomTo(scale / ZOOM_STEP)}
        >
          <ZoomOut size={20} />
        </button>
        <button
          className="iv-zoom"
          title={zoom === null ? t('imageViewer.actualSize') : t('imageViewer.fit')}
          onClick={() => toggle()}
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          className="icon-btn"
          title={t('imageViewer.zoomIn')}
          onClick={() => zoomTo(scale * ZOOM_STEP)}
        >
          <ZoomIn size={20} />
        </button>
        {modal.link && (
          <button
            className="icon-btn"
            title={t('imageViewer.openInNextcloud')}
            onClick={() => modal.link && void window.hubbub.app.openExternal(modal.link)}
          >
            <Download size={20} />
          </button>
        )}
        <button className="icon-btn" title={t('common:actions.close')} onClick={close}>
          <X size={20} />
        </button>
      </header>
      <div
        ref={body}
        className={`iv-body${overflows ? ' pannable' : ''}${dragging ? ' dragging' : ''}`}
        onPointerDown={(e) => {
          const el = body.current
          drag.current = null
          if (!el || !overflows || e.button !== 0) return
          drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false }
          // Keeps the drag going outside the window; dragging works without it
          try {
            el.setPointerCapture(e.pointerId)
          } catch {
            /* not an active pointer */
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          const el = body.current
          if (!d || !el || !(e.buttons & 1)) return
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return
          d.moved = true
          setDragging(true)
          el.scrollLeft = d.left - (e.clientX - d.x)
          el.scrollTop = d.top - (e.clientY - d.y)
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <div className="iv-canvas">
          <img
            ref={img}
            src={modal.src}
            alt={modal.name}
            draggable={false}
            style={
              natural
                ? { width: natural.w * scale, height: natural.h * scale }
                : { visibility: 'hidden', maxWidth: '100%' }
            }
            className={!overflows && fit < 1 && zoom === null ? 'zoomable' : undefined}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => toggle({ x: e.clientX, y: e.clientY })}
          />
        </div>
      </div>
    </div>
  )
}

function CertificateModal({ modal }: { modal: Extract<ModalState, { type: 'certificate' }> }) {
  const { t } = useTranslation(['modals', 'common'])
  const [error, setError] = useState<string | null>(null)
  const trust = async (): Promise<void> => {
    try {
      await window.hubbub.certificates.trust(modal.cert.host, modal.cert.fingerprint)
      close()
      void getSync(modal.accountId)?.poke()
    } catch (err) {
      setError(errorText(err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }
  return (
    <Modal
      title={t('certificate.title')}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-danger" onClick={() => void trust()}>
            {t('certificate.trust')}
          </button>
        </>
      }
    >
      {error && <div className="error-box">{error}</div>}
      <CertificateDetails cert={modal.cert} />
    </Modal>
  )
}
