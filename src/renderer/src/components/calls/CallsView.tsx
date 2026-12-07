import { useEffect, useMemo, useState } from 'react'
import {
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  RefreshCw
} from 'lucide-react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { requestCall } from '@renderer/calls/call'
import type { CallDirection, CallEntry } from '@renderer/lib/call-log'
import { formatDateSeparator } from '@renderer/lib/messages'
import { roomTitle } from '@renderer/lib/rooms'
import { useApp } from '@renderer/store/app'
import { openRoom } from '@renderer/sync/actions'
import { loadCallLog, markCallsSeen, useCallLog } from '@renderer/sync/call-log'
import { Avatar } from '../common/Avatar'
import { openProfileCard } from '../common/ProfileCard'
import { dateLocale } from '@renderer/lib/locale'

// Calls: the calls you made, took and missed in your conversations, newest first and by day, with who,
// when and for how long. Call back, or open the conversation.

type Filter = 'all' | 'missed' | 'outgoing' | 'incoming'

const FILTERS: Filter[] = ['all', 'missed', 'outgoing', 'incoming']

const DIRECTION_ICON: Record<CallDirection, React.ReactNode> = {
  outgoing: <PhoneOutgoing size={16} />,
  incoming: <PhoneIncoming size={16} />,
  missed: <PhoneMissed size={16} />,
  unanswered: <PhoneOff size={16} />
}

const matches = (c: CallEntry, f: Filter): boolean =>
  f === 'all' ||
  (f === 'outgoing' ? c.direction === 'outgoing' || c.direction === 'unanswered' : c.direction === f)

function formatDuration(t: TFunction<'calls'>, s: number): string {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h
    ? t('log.duration.hours', { h, m })
    : m
      ? sec
        ? t('log.duration.minutesSeconds', { m, s: sec })
        : t('log.duration.minutes', { m })
      : t('log.duration.seconds', { s: sec })
}

export function CallsView({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['calls', 'common'])
  const account = useApp((s) => s.accounts[accountId])
  const log = useCallLog((s) => s.accounts[accountId])
  const [filter, setFilter] = useState<Filter>('all')
  const roomsLoaded = !!account?.roomsLoaded

  useEffect(() => {
    if (!roomsLoaded) return
    void loadCallLog(accountId)
    markCallsSeen(accountId)
    // Calls that end while it shows come in by themselves; this catches the rest now and then
    const timer = setInterval(() => void loadCallLog(accountId), 120_000)
    return () => {
      clearInterval(timer)
      markCallsSeen(accountId)
    }
  }, [accountId, roomsLoaded])

  const days = useMemo(() => {
    const out: { label: string; calls: CallEntry[] }[] = []
    for (const c of (log?.calls ?? []).filter((x) => matches(x, filter))) {
      const label = formatDateSeparator(c.startedAt)
      const day = out[out.length - 1]
      if (day?.label === label) day.calls.push(c)
      else out.push({ label, calls: [c] })
    }
    return out
  }, [log?.calls, filter])

  return (
    <main className="center calls-view">
      <header className="channel-header">
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{t('common:apps.calls')}</span>
          </div>
          <div className="ch-meta">{t('log.sub')}</div>
        </div>
        <button
          className="icon-btn"
          title={t('log.refresh')}
          disabled={log?.loading}
          onClick={() => void loadCallLog(accountId)}
        >
          <RefreshCw size={17} className={log?.loading ? 'spin' : undefined} />
        </button>
      </header>
      <div className="threads-tabs">
        {FILTERS.map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {t(`log.filter.${f}`)}
          </button>
        ))}
      </div>
      <div className="threads-view calls-list">
        {log?.error && <p className="calls-note">{log.error}</p>}
        {!days.length ? (
          <div className="empty-state">
            {log?.loading || !roomsLoaded ? (
              <>
                <div className="spinner" />
                <p>{t('log.looking')}</p>
              </>
            ) : (
              <>
                <Phone size={48} strokeWidth={1.5} />
                <h2>{t(`log.empty.${filter}`)}</h2>
                <p>{t('log.emptySub')}</p>
              </>
            )}
          </div>
        ) : (
          days.map((day) => (
            <section key={day.label}>
              <div className="activity-day">{day.label}</div>
              {day.calls.map((c) => (
                <CallRow
                  key={`${c.token}/${c.id}`}
                  accountId={accountId}
                  c={c}
                  selfName={account?.user?.displayname}
                />
              ))}
            </section>
          ))
        )}
      </div>
    </main>
  )
}

function CallRow({ accountId, c, selfName }: { accountId: string; c: CallEntry; selfName?: string }) {
  const { t } = useTranslation(['calls', 'common'])
  const room = useApp((s) => s.accounts[accountId]?.rooms[c.token])
  const oneToOne = room?.type === 1 || room?.type === 5
  const who = c.people.length
    ? c.people.map((p) => p.name).join(', ')
    : room
      ? roomTitle(room, selfName)
      : t('call')
  const title = oneToOne || !room ? who : roomTitle(room, selfName)
  const time = new Date(c.startedAt * 1000).toLocaleTimeString(dateLocale(), {
    hour: '2-digit',
    minute: '2-digit'
  })
  const detail = [
    t(`log.direction.${c.direction}`),
    c.direction === 'missed' && !oneToOne ? t('log.startedBy', { name: c.startedBy.name }) : null,
    !oneToOne && room && c.people.length ? t('log.with', { names: who }) : null,
    c.duration !== undefined && c.direction !== 'missed' ? formatDuration(t, c.duration) : null
  ]
    .filter(Boolean)
    .join(' · ')
  const person = oneToOne ? c.people[0] : undefined
  return (
    <div className={`call-row ${c.direction}`} onClick={() => room && openRoom(accountId, c.token)}>
      <span
        className="call-row-avatar"
        title={person ? t('log.about', { name: person.name }) : undefined}
        onClick={(e) => {
          if (!person) return
          e.stopPropagation()
          openProfileCard(accountId, person.id, person.name, e.currentTarget)
        }}
      >
        <Avatar
          accountId={accountId}
          userId={person?.id}
          roomToken={person ? undefined : c.token}
          name={title}
          size={36}
        />
        <span className={`call-row-dir ${c.direction}`}>{DIRECTION_ICON[c.direction]}</span>
      </span>
      <span className="call-row-text">
        <span className="call-row-title">{title}</span>
        <span className="call-row-sub">{detail}</span>
      </span>
      <span className="call-row-time" title={new Date(c.startedAt * 1000).toLocaleString(dateLocale())}>
        {time}
      </span>
      {room && (
        <span className="call-row-actions">
          <button
            className="icon-btn small"
            title={t('log.openConversation')}
            onClick={(e) => {
              e.stopPropagation()
              openRoom(accountId, c.token)
            }}
          >
            <MessageSquare size={16} />
          </button>
          <button
            className="icon-btn small call-back"
            title={oneToOne ? t('log.callBack', { name: who }) : t('log.startHere')}
            onClick={(e) => {
              e.stopPropagation()
              void requestCall(accountId, c.token)
            }}
          >
            <Phone size={16} />
          </button>
        </span>
      )}
    </div>
  )
}
