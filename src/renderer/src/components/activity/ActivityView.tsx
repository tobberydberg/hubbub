import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Activity as ActivityIcon,
  AtSign,
  CalendarDays,
  CheckSquare,
  FolderOpen,
  KanbanSquare,
  MessageSquare,
  Share2,
  ShieldCheck,
  Star,
  Users
} from 'lucide-react'
import { media } from '@shared/ipc'
import type { Activity } from '@renderer/api/talk'
import { activityParts } from '@renderer/lib/activity'
import { formatTime } from '@renderer/lib/calendar-time'
import { formatDateSeparator } from '@renderer/lib/messages'
import type { AccountState } from '@renderer/store/app'
import { useActivity, useActivityFilters } from '@renderer/sync/activity'
import { openInNextcloud } from '@renderer/sync/files'
import { openLink } from '@renderer/sync/notifications'
import { Avatar } from '../common/Avatar'

// Nextcloud's Activity stream: what happened to your files, shares, calendars, tasks, comments and
// more, newest first and by day, as in the Activity app. Files open in a Nextcloud window, Talk links
// in Hubbub.

const ICONS: Record<string, ReactNode> = {
  files: <FolderOpen size={18} />,
  files_sharing: <Share2 size={18} />,
  dav: <CalendarDays size={18} />,
  calendar: <CalendarDays size={18} />,
  calendar_todo: <CheckSquare size={18} />,
  comments: <MessageSquare size={18} />,
  deck: <KanbanSquare size={18} />,
  circles: <Users size={18} />,
  contacts: <Users size={18} />,
  settings: <ShieldCheck size={18} />,
  security: <ShieldCheck size={18} />,
  files_favorites: <Star size={18} />,
  spreed: <AtSign size={18} />
}

/** The filters shown first; the server's others follow */
const FIRST = ['all', 'by', 'self']

export function ActivityView({ account }: { account: AccountState }) {
  const { t } = useTranslation(['today', 'common'])
  const accountId = account.info.id
  const [filter, setFilter] = useState('all')
  const filters = useActivityFilters(accountId)
  const list = useActivity(accountId, filter)
  const tabs = (filters ?? [])
    .filter((f) => f.id !== 'focused')
    .sort((a, b) => {
      const ia = FIRST.indexOf(a.id)
      const ib = FIRST.indexOf(b.id)
      return (ia < 0 ? FIRST.length : ia) - (ib < 0 ? FIRST.length : ib)
    })

  const days: { label: string; items: Activity[] }[] = []
  for (const a of list.items) {
    const label = formatDateSeparator(new Date(a.datetime).getTime() / 1000)
    const day = days[days.length - 1]
    if (day?.label === label) day.items.push(a)
    else days.push({ label, items: [a] })
  }

  return (
    <main className="center">
      <header className="channel-header">
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{t('common:apps.activity')}</span>
          </div>
          <div className="ch-meta">{t('activity.subtitle')}</div>
        </div>
      </header>
      {tabs.length > 0 && (
        <div className="threads-tabs activity-tabs">
          {tabs.map((f) => (
            <button key={f.id} className={filter === f.id ? 'active' : ''} onClick={() => setFilter(f.id)}>
              {f.id === 'all' ? t('activity.all') : f.name}
            </button>
          ))}
        </div>
      )}
      <div className="threads-view activity-view">
        {list.error ? (
          <div className="empty-state">
            <ActivityIcon size={48} />
            <p>{list.error}</p>
          </div>
        ) : list.loading && !list.items.length ? (
          <div className="empty-state">
            <div className="spinner" />
          </div>
        ) : !list.items.length ? (
          <div className="empty-state">
            <ActivityIcon size={48} />
            <h2>{t('activity.emptyTitle')}</h2>
            <p>{t('activity.empty')}</p>
          </div>
        ) : (
          days.map((day) => (
            <section key={day.label}>
              <div className="activity-day">{day.label}</div>
              {day.items.map((a) => (
                <ActivityRow key={a.activity_id} accountId={accountId} a={a} />
              ))}
            </section>
          ))
        )}
        {list.more && !list.error && (
          <div className="activity-more">
            <button className="btn btn-tertiary small" disabled={list.loading} onClick={list.loadMore}>
              {list.loading ? t('common:status.loading') : t('activity.showOlder')}
            </button>
          </div>
        )}
      </div>
    </main>
  )
}

function ActivityRow({ accountId, a }: { accountId: string; a: Activity }) {
  const previews = (a.previews ?? []).filter((p) => !p.isMimeTypeIcon && p.fileId).slice(0, 4)
  return (
    <div className="activity-item" onClick={() => a.link && openLink(accountId, a.link)}>
      <span className="activity-icon">
        {a.user && a.user !== '' ? (
          <Avatar accountId={accountId} userId={a.user} name={a.user} size={32} />
        ) : (
          (ICONS[a.app] ?? <ActivityIcon size={18} />)
        )}
        <span className="activity-app">{ICONS[a.type] ?? ICONS[a.app] ?? <ActivityIcon size={12} />}</span>
      </span>
      <div className="activity-body">
        <div className="activity-subject">
          {activityParts(a).map((part, i) =>
            'text' in part ? (
              <span key={i}>{part.text}</span>
            ) : part.param.type === 'file' && part.param.link ? (
              <button
                key={i}
                className="activity-param link"
                title={part.param.path ?? part.param.name}
                onClick={(e) => {
                  e.stopPropagation()
                  openInNextcloud(accountId, part.param.link!)
                }}
              >
                {part.param.name}
              </button>
            ) : (
              <b key={i} className="activity-param">
                {part.param.name}
              </b>
            )
          )}
        </div>
        {a.message && <div className="activity-message">{a.message}</div>}
        {previews.length > 0 && (
          <div className="activity-previews">
            {previews.map((p) => (
              <button
                key={p.fileId}
                title={p.filename}
                onClick={(e) => {
                  e.stopPropagation()
                  openInNextcloud(accountId, p.link)
                }}
              >
                <img
                  src={media.preview(accountId, String(p.fileId), 160)}
                  alt={p.filename ?? ''}
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="activity-time">{formatTime(new Date(a.datetime).getTime())}</span>
    </div>
  )
}
