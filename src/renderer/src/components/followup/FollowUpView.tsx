import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import { t as translate } from '@renderer/i18n'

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
    ? translate('today:followUp.today')
    : d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
  return item.allDay
    ? day
    : translate('today:followUp.dayTime', {
        day,
        time: d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
      })
}

export function FollowUpRow({ accountId, item }: { accountId: string; item: FollowEntry }) {
  const { t } = useTranslation(['today', 'common'])
  const later = (): void =>
    pickTime(
      item.source === 'reminder' ? t('followUp.remindMe') : t('followUp.title'),
      t('followUp.move'),
      laterChoices()[3].at,
      (at) => void followUpLater(accountId, item, at * 1000)
    )
  return (
    <div className="followup-row">
      <button
        className="followup-done"
        title={item.source === 'invitation' ? t('followUp.answer') : t('common:actions.done')}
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
        <button className="icon-btn small" title={t('followUp.later')} onClick={later}>
          <Clock size={15} />
        </button>
      )}
      <button
        className="icon-btn small"
        title={t('common:actions.open')}
        onClick={() => void openFollowUp(accountId, item)}
      >
        <ExternalLink size={15} />
      </button>
    </div>
  )
}

const DUE_CHOICES = [
  { labelKey: 'followUp.due.none', days: null },
  { labelKey: 'followUp.due.today', days: 0 },
  { labelKey: 'followUp.due.tomorrow', days: 1 },
  { labelKey: 'followUp.due.week', days: 7 }
] as const

export function FollowUpView({ account }: { account: AccountState }) {
  const { t } = useTranslation(['today', 'common'])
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
            <span className="ch-title">{t('followUp.title')}</span>
          </div>
          <div className="ch-meta">{t('followUp.subtitle')}</div>
        </div>
        <button
          className="icon-btn"
          title={t('followUp.lookAgain')}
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
            placeholder={t('followUp.addPlaceholder')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add()
            }}
          />
          <select
            className="setting-select"
            aria-label={t('followUp.when')}
            value={due === null ? '' : String(due)}
            onChange={(e) => setDue(e.target.value === '' ? null : Number(e.target.value))}
          >
            {DUE_CHOICES.map((c) => (
              <option key={c.labelKey} value={c.days === null ? '' : String(c.days)}>
                {t(c.labelKey)}
              </option>
            ))}
          </select>
          <button
            className="btn btn-primary small"
            disabled={!title.trim() || adding}
            onClick={() => void add()}
          >
            {t('common:actions.add')}
          </button>
        </div>
        {!state?.loaded ? (
          <p className="today-empty">{t('followUp.gathering')}</p>
        ) : !groups.length ? (
          <div className="empty-state">
            <ListChecks size={28} />
            <p>{t('followUp.empty')}</p>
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
