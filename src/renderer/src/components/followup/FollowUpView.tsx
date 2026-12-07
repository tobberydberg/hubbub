import { useEffect, useState } from 'react'
import {
  AlarmClock,
  CalendarDays,
  Check,
  CheckSquare,
  Clock,
  ExternalLink,
  ListChecks,
  Mail,
  NotebookPen,
  Plus,
  RotateCw,
  Star
} from 'lucide-react'
import { groupFollowUps, type FollowSource } from '@renderer/lib/followup'
import { laterChoices } from '@renderer/lib/time'
import type { AccountState } from '@renderer/store/app'
import {
  addFollowUpTask,
  followUpDone,
  followUpLater,
  loadFollowUp,
  openFollowUp,
  useFollowUp,
  type FollowEntry
} from '@renderer/sync/followup'
import { pickTime } from '@renderer/sync/messaging'
import { dropInFollowUp } from '@renderer/sync/drops'
import { useDropTarget } from '../common/drop'
import { dateLocale } from '@renderer/lib/locale'

// Follow up: what you said you'd come back to, by when: overdue, today, this week, later, without a date.
// Each can be done, moved to later or opened where it is; new ones go into the task list "Follow up".

const ICON: Record<FollowSource, React.ReactNode> = {
  'mail-starred': <Star size={16} />,
  'mail-snoozed': <Mail size={16} />,
  reminder: <AlarmClock size={16} />,
  task: <CheckSquare size={16} />,
  invitation: <CalendarDays size={16} />,
  action: <NotebookPen size={16} />
}

const NONE: FollowEntry[] = []

export function whenLabel(item: { due: number | null; allDay?: boolean }): string {
  if (item.due === null) return ''
  const d = new Date(item.due)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const day = sameDay
    ? 'Today'
    : d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
  return item.allDay
    ? day
    : `${day}, ${d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}`
}

export function FollowUpRow({ accountId, item }: { accountId: string; item: FollowEntry }) {
  const later = (): void =>
    pickTime(
      item.source === 'reminder' ? 'Remind me' : 'Follow up',
      'Move',
      laterChoices()[3].at,
      (at) => void followUpLater(accountId, item, at * 1000)
    )
  return (
    <div className="followup-row">
      <button
        className="followup-done"
        title={item.source === 'invitation' ? 'Answer it' : 'Done'}
        onClick={() => void followUpDone(accountId, item)}
      >
        <Check size={14} />
      </button>
      <span className="followup-icon">{ICON[item.source]}</span>
      <button className="followup-text" onClick={() => void openFollowUp(accountId, item)}>
        <span className="followup-title">{item.title}</span>
        {item.sub && <span className="followup-sub">{item.sub}</span>}
      </button>
      {item.due !== null && <span className="followup-when">{whenLabel(item)}</span>}
      {item.source !== 'invitation' && (
        <button className="icon-btn small" title="Later…" onClick={later}>
          <Clock size={15} />
        </button>
      )}
      <button className="icon-btn small" title="Open" onClick={() => void openFollowUp(accountId, item)}>
        <ExternalLink size={15} />
      </button>
    </div>
  )
}

const DUE_CHOICES: { label: string; days: number | null }[] = [
  { label: 'No date', days: null },
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In a week', days: 7 }
]

export function FollowUpView({ account }: { account: AccountState }) {
  const accountId = account.info.id
  const state = useFollowUp((s) => s.accounts[accountId])
  const items = state?.items ?? NONE
  const [title, setTitle] = useState('')
  const [due, setDue] = useState<number | null>(1)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    void loadFollowUp(accountId)
  }, [accountId])

  const groups = groupFollowUps(items, Date.now())
  const add = async (): Promise<void> => {
    if (!title.trim()) return
    setAdding(true)
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    if (due !== null) d.setDate(d.getDate() + due)
    const ok = await addFollowUpTask(accountId, {
      title: title.trim(),
      ...(due !== null ? { dueDay: d.getTime() } : {})
    })
    setAdding(false)
    if (ok) setTitle('')
  }

  // Anything dragged here: a Follow up task for tomorrow
  const drop = useDropTarget(
    ['mail', 'message', 'file', 'person'],
    (item) => void dropInFollowUp(accountId, item)
  )
  return (
    <main className={`center${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      <header className="channel-header">
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">Follow up</span>
          </div>
          <div className="ch-meta">
            Starred and snoozed mail, reminders, your “Follow up” tasks, invitations and action items
          </div>
        </div>
        <button
          className="icon-btn"
          title="Look again"
          disabled={state?.loading}
          onClick={() => void loadFollowUp(accountId)}
        >
          <RotateCw size={17} className={state?.loading ? 'spin' : undefined} />
        </button>
      </header>
      <div className="followup-view">
        <div className="followup-add">
          <Plus size={16} />
          <input
            className="input"
            placeholder="Add something to follow up on"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add()
            }}
          />
          <select
            className="setting-select"
            aria-label="When"
            value={due === null ? '' : String(due)}
            onChange={(e) => setDue(e.target.value === '' ? null : Number(e.target.value))}
          >
            {DUE_CHOICES.map((c) => (
              <option key={c.label} value={c.days === null ? '' : String(c.days)}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            className="btn btn-primary small"
            disabled={!title.trim() || adding}
            onClick={() => void add()}
          >
            Add
          </button>
        </div>
        {!state?.loaded ? (
          <p className="today-empty">Gathering what’s open…</p>
        ) : !groups.length ? (
          <div className="empty-state">
            <ListChecks size={28} />
            <p>
              Nothing to follow up on. Star a mail, set a reminder on a message, or use “Follow up on this…”.
            </p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.group} className={`followup-group ${g.group}`}>
              <h3>
                {g.label} <span className="followup-count">{g.items.length}</span>
              </h3>
              {g.items.map((i) => (
                <FollowUpRow key={i.key} accountId={accountId} item={i} />
              ))}
            </section>
          ))
        )}
        {state?.errors.map((e) => (
          <p key={e} className="imap-note error">
            {e}
          </p>
        ))}
      </div>
    </main>
  )
}
