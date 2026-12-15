import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { t } from '@renderer/i18n'
import {
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Globe,
  Lock,
  Palette,
  Plus,
  Settings2,
  Upload,
  UserPlus,
  Users,
  Video
} from 'lucide-react'
import type { Answer, CalendarEvent, CalendarInfo } from '@renderer/lib/caldav'
import {
  addMonths,
  formatDate,
  formatEventTime,
  formatTime,
  weekNumberOf,
  isSameDay,
  startOfDay,
  startOfMonth,
  viewRange
} from '@renderer/lib/calendar-time'
import { answerInvitation } from '@renderer/sync/calendar-edit'
import { setApp, useActiveAccount } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useCall } from '@renderer/store/call'
import { useExternal } from '@renderer/store/external'
import { usePrefs } from '@renderer/store/prefs'
import {
  joinEventCall,
  nextcloudCalendarUrl,
  openEvent,
  openInvitations,
  setCalendarColor,
  setCalendarDate,
  showCalendar,
  upcomingEvents
} from '@renderer/sync/calendar'
import { mayAnswer, mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { CallWidget } from '../calls/CallWidget'
import { ColorPicker } from '../common/ColorPicker'
import { anchorFrom, Popover, type Anchor } from '../common/Menu'
import { CALENDAR_COLORS } from './CalendarSourceDialog'
import { useMsShown } from '@renderer/sync/microsoft'
import { useMicrosoft } from '@renderer/store/microsoft'
import { dateLocale } from '@renderer/lib/locale'
import { answerPendingShare, loadPendingShares, usePendingShares } from '@renderer/sync/calendar-manage'
import { CalendarSettingsDialog, NewCalendarDialog } from './CalendarSettingsDialog'
import { PersonCalendarDialog } from './PersonCalendarDialog'
import { MsBusyDialog } from './MsBusyDialog'
import { msBusySourceId } from '@renderer/lib/busy'
import { parseMsHref } from '@renderer/lib/graph-map'
import { msBusyIntoId } from '@renderer/lib/ms-busy-into'
import { PartSettingsButton } from '../common/PartSettings'
import { SidebarHead } from '../sidebar/SidebarHead'
import { newEvent } from '../sidebar/NewActions'
import { paced } from '@renderer/sync/pace'

// The calendar's sidebar: a month to pick dates from, the calendars to show, and what's next.

export function CalendarSidebar() {
  const account = useActiveAccount()
  if (!account) return <aside className="sidebar" />
  return <SidebarFor accountId={account.info.id} label={account.info.label} />
}

function SidebarFor({ accountId, label }: { accountId: string; label: string }) {
  const { t } = useTranslation('calendar')
  const changes = mayChange(useCalendarAccess(accountId))
  const [person, setPerson] = useState(false)
  return (
    <aside className="sidebar">
      {person && <PersonCalendarDialog accountId={accountId} onClose={() => setPerson(false)} />}
      <SidebarHead title={<span className="sidebar-header-title static">{label}</span>}>
        <PartSettingsButton part="calendar" />
      </SidebarHead>
      <div className="sidebar-scroll cal-side">
        {changes ? (
          <button className="cal-new" onClick={() => newEvent(accountId)}>
            <Plus size={16} /> {t('sidebar.newEvent')}
          </button>
        ) : (
          <p className="cal-view-only">{t('sidebar.viewOnly')}</p>
        )}
        <MiniMonth accountId={accountId} />
        <PendingShares accountId={accountId} />
        <CalendarList accountId={accountId} changes={changes} />
        <NextUp accountId={accountId} />
        <Invitations accountId={accountId} />
        <button
          className="cal-side-link"
          onClick={() => void window.hubbub.app.openExternal(nextcloudCalendarUrl(accountId, Date.now()))}
        >
          <ExternalLink size={14} /> {t('sidebar.openNextcloud')}
        </button>
        <div className="cal-side-io">
          {changes && (
            <button
              className="cal-side-link"
              onClick={() => setApp({ modal: { type: 'calendar-io', accountId, mode: 'import' } })}
            >
              <Upload size={14} /> {t('sidebar.import')}
            </button>
          )}
          <button
            className="cal-side-link"
            onClick={() => setApp({ modal: { type: 'calendar-io', accountId, mode: 'export' } })}
          >
            <Download size={14} /> {t('sidebar.export')}
          </button>
        </div>
        <button
          className="cal-side-link"
          onClick={() => setApp({ modal: { type: 'calendar-source', accountId } })}
        >
          <CalendarPlus size={14} /> {t('sidebar.addSource')}
        </button>
        <button className="cal-side-link" onClick={() => setPerson(true)}>
          <UserPlus size={14} /> {t('calendar.person.open')}
        </button>
      </div>
      <CallWidget />
    </aside>
  )
}

function MiniMonth({ accountId }: { accountId: string }) {
  const { t } = useTranslation('calendar')
  const date = useCalendar((s) => s.date)
  const view = usePrefs((s) => s.calendarView)
  const weeks = usePrefs((s) => s.calendarWeekNumbers)
  const [month, setMonth] = useState(() => startOfMonth(date))
  // Follow the main view when it moves to another month
  useEffect(() => setMonth(startOfMonth(date)), [date])
  const { days } = viewRange('month', month)
  const shown = viewRange(view, date)
  const today = Date.now()
  const m = new Date(month).getMonth()
  return (
    <div className="mini-month">
      <div className="mini-month-head">
        <span>{new Date(month).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}</span>
        <button
          className="mini-btn"
          title={t('sidebar.previousMonth')}
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={14} />
        </button>
        <button
          className="mini-btn"
          title={t('sidebar.nextMonth')}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={14} />
        </button>
      </div>
      <div className={`mini-month-grid${weeks ? ' weeks' : ''}`}>
        {weeks && (
          <span className="wd wk" title={t('sidebar.week')}>
            {t('sidebar.weekShort')}
          </span>
        )}
        {days.slice(0, 7).map((d) => (
          <span key={`h${d}`} className="wd">
            {new Date(d).toLocaleDateString(dateLocale(), { weekday: 'narrow' })}
          </span>
        ))}
        {days.map((d, i) => {
          const inView = view !== 'month' && view !== 'agenda' && d >= shown.start && d < shown.end
          return (
            <Fragment key={d}>
              {weeks && i % 7 === 0 && (
                <button
                  className="wk"
                  title={t('sidebar.weekN', { week: weekNumberOf(d) })}
                  onClick={() => setCalendarDate(accountId, d)}
                >
                  {weekNumberOf(d)}
                </button>
              )}
              <button
                className={[
                  new Date(d).getMonth() !== m ? 'out' : '',
                  inView ? 'in-view' : '',
                  isSameDay(d, today) ? 'today' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setCalendarDate(accountId, d)}
              >
                {new Date(d).getDate()}
              </button>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

const NONE: string[] = []
const NONE_CALENDARS: CalendarInfo[] = []

/** The rest of the invitations are behind "Show more", so the month and calendars stay in view */
const INVITATIONS_SHOWN = 3

const ANSWERS = [
  { answer: 'ACCEPTED', label: 'yes' },
  { answer: 'TENTATIVE', label: 'maybe' },
  { answer: 'DECLINED', label: 'no' }
] as const satisfies { answer: Answer; label: string }[]

/** Invitations the user hasn't answered: from colleagues, and from mail when that is on */
function Invitations({ accountId }: { accountId: string }) {
  const { t } = useTranslation('calendar')
  useCalendar((s) => s.accounts[accountId]?.invitations)
  const [busy, setBusy] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const answers = mayAnswer(useCalendarAccess(accountId))
  const list = openInvitations(accountId)
  if (!list.length) return null
  const shown = all ? list : list.slice(0, INVITATIONS_SHOWN)
  const answer = async (e: CalendarEvent, a: Answer): Promise<void> => {
    setBusy(e.id)
    await answerInvitation(accountId, e, a)
    setBusy(null)
  }
  return (
    <div className="cal-section">
      <div className="cal-section-title">{t('sidebar.invitations', { count: list.length })}</div>
      {shown.map((e) => (
        <div
          key={e.id}
          className={`cal-invite${busy === e.id ? ' busy' : ''}`}
          onClick={() => {
            setCalendarDate(accountId, startOfDay(e.start))
            openEvent(accountId, e)
          }}
        >
          <b>{e.title}</b>
          <span className="cal-invite-when">
            {formatDate(e.start)} · {formatEventTime(e)}
          </span>
          {e.organizer && (
            <span className="cal-invite-from">
              {t('sidebar.from', { name: e.organizer.name || e.organizer.email })}
            </span>
          )}
          {answers && (
            <span className="cal-invite-answers">
              {ANSWERS.map((x) => (
                <button
                  key={x.answer}
                  disabled={busy === e.id}
                  onClick={(ev) => {
                    ev.stopPropagation()
                    void answer(e, x.answer)
                  }}
                >
                  {t(`rsvp.${x.label}`)}
                </button>
              ))}
            </span>
          )}
        </div>
      ))}
      {list.length > INVITATIONS_SHOWN && (
        <button className="cal-side-link" onClick={() => setAll(!all)}>
          {all ? t('sidebar.showFewer') : t('sidebar.showMore', { count: list.length - INVITATIONS_SHOWN })}
        </button>
      )}
    </div>
  )
}

/** Calendars shared from other Nextcloud servers, waiting to be accepted (the only shares that wait) */
function PendingShares({ accountId }: { accountId: string }) {
  const { t } = useTranslation('calendar')
  const list = usePendingShares((s) => s.byAccount[accountId]?.list)
  const answers = mayChange(useCalendarAccess(accountId))
  const [busy, setBusy] = useState<number | null>(null)
  // Asked for when the calendar shows, then now and then while it does (less often while nobody looks)
  useEffect(() => {
    void loadPendingShares(accountId)
    const timer = setInterval(
      paced(() => void loadPendingShares(accountId)),
      60_000
    )
    return () => clearInterval(timer)
  }, [accountId])
  if (!list?.length) return null
  return (
    <div className="cal-section">
      <div className="cal-section-title">{t('calendar.shared.pendingTitle', { count: list.length })}</div>
      {list.map((p) => (
        <div key={p.id} className={`cal-invite cal-pending${busy === p.id ? ' busy' : ''}`}>
          <b>
            <span className="cal-dot" style={{ background: p.color ?? 'var(--button-bg)' }} /> {p.name}
          </b>
          <span className="cal-invite-from">
            {t('calendar.shared.pendingFrom', { owner: p.ownerName, server: p.server })}
          </span>
          <span className="cal-invite-when">
            {p.writable ? t('calendar.manage.canEdit') : t('calendar.manage.viewOnly')}
            {!p.events && ` · ${t('calendar.shared.tasksOnly')}`}
          </span>
          {answers && (
            <span className="cal-invite-answers">
              {([true, false] as const).map((accept) => (
                <button
                  key={String(accept)}
                  disabled={busy === p.id}
                  onClick={async () => {
                    setBusy(p.id)
                    await answerPendingShare(accountId, p, accept)
                    setBusy(null)
                  }}
                >
                  {accept ? t('calendar.shared.accept') : t('calendar.shared.decline')}
                </button>
              ))}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function CalendarList({ accountId, changes }: { accountId: string; changes: boolean }) {
  const { t } = useTranslation(['calendar', 'common'])
  const [coloring, setColoring] = useState<{ anchor: Anchor; href: string } | null>(null)
  // The settings of a calendar (by its path), or a new one
  const [settings, setSettings] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  // A Microsoft calendar's busy time setting, by its path
  const [msBusy, setMsBusy] = useState<string | null>(null)
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const external = useCalendar((s) => s.accounts[accountId]?.external) ?? NONE_CALENDARS
  const microsoft = useCalendar((s) => s.accounts[accountId]?.microsoft) ?? NONE_CALENDARS
  const ms = useMsShown(accountId, 'calendar')
  const msBusyStatus = useMicrosoft((s) => s.busy)
  const msAccounts = useMicrosoft((s) => s.accounts)
  const msErrors = useMicrosoft((s) =>
    ms.accounts
      .map((id) => s.errors[`${id}/calendar`])
      .filter(Boolean)
      .join(' · ')
  )
  const error = useCalendar((s) => s.accounts[accountId]?.error)
  const sources = useExternal((s) => s.sources)
  const status = useExternal((s) => s.status)
  // Selected as stored: a fresh [] on every read would re-render forever
  const hidden = usePrefs((s) => s.hiddenCalendars[accountId]) ?? NONE
  const toggle = (href: string): void => {
    const all = usePrefs.getState().hiddenCalendars
    const now = hidden.includes(href) ? hidden.filter((h) => h !== href) : [...hidden, href]
    usePrefs.getState().set({ hiddenCalendars: { ...all, [accountId]: now } })
  }
  const own = (calendars ?? []).filter((c) => !c.sharedBy && !c.subscription)
  const shared = (calendars ?? []).filter((c) => c.sharedBy)
  const subscriptions = (calendars ?? []).filter((c) => c.subscription)
  const mine = sources.filter((s) => s.accountId === accountId)
  const edit = (sourceId: string): void => setApp({ modal: { type: 'calendar-source', accountId, sourceId } })
  const item = (c: CalendarInfo, note?: string, onEdit?: () => void): React.ReactNode => {
    const on = !hidden.includes(c.href)
    return (
      <div key={c.href} className="cal-item-row">
        <button className="cal-item" role="checkbox" aria-checked={on} onClick={() => toggle(c.href)}>
          <span
            className="cal-swatch"
            style={on ? { background: c.color, borderColor: c.color } : { borderColor: c.color }}
          >
            {on && <Check size={11} strokeWidth={3.5} />}
          </span>
          <span className="cal-item-name" title={c.sharedBy ? `${c.name} · ${c.sharedBy}` : c.name}>
            {c.name}
          </span>
          {note !== undefined ? (
            note && <span className="cal-item-note">{note}</span>
          ) : c.sharedBy ? (
            <span className="cal-item-note">
              {!c.writable && (
                <Lock
                  size={11}
                  className="cal-item-lock"
                  aria-label={t('calendar.shared.readOnlyBy', { owner: c.sharedBy })}
                />
              )}
              {/* Said in the window's language now, not the one it had when the list was read */}
              {c.federated ? t('calendar.shared.otherServer') : c.sharedBy}
            </span>
          ) : !c.writable && !c.subscription ? (
            <span className="cal-item-note">{t('sidebar.readOnly')}</span>
          ) : (
            (!!c.shares?.length || c.publicUrl) && (
              <span className="cal-item-note">
                {!!c.shares?.length && (
                  <Users
                    size={12}
                    className="cal-item-lock"
                    aria-label={t('calendar.shared.sharedWith', { count: c.shares.length })}
                  />
                )}
                {c.publicUrl && (
                  <Globe size={12} className="cal-item-lock" aria-label={t('calendar.shared.published')} />
                )}
              </span>
            )
          )}
        </button>
        {onEdit && (
          <button className="cal-item-edit" title={t('common:settings')} onClick={onEdit}>
            <Settings2 size={13} />
          </button>
        )}
        {/* A Nextcloud calendar's own settings: rename, share, publish, delete or leave */}
        {!onEdit && !c.source && (
          <button
            className="cal-item-edit"
            title={t('calendar.manage.settingsOf', { name: c.name })}
            aria-label={t('calendar.manage.settingsOf', { name: c.name })}
            onClick={() => setSettings(c.href)}
          >
            <Settings2 size={13} />
          </button>
        )}
        {/* Nextcloud's own calendars; those from elsewhere get theirs in their settings */}
        {changes && !c.source && (
          <button
            className="cal-item-edit"
            title={t('sidebar.color')}
            onClick={(e) => setColoring({ anchor: anchorFrom(e.currentTarget), href: c.href })}
          >
            <Palette size={13} />
          </button>
        )}
      </div>
    )
  }
  // A Microsoft calendar's settings (its busy time copied into Nextcloud), and what went wrong copying it
  const msEditing = msBusy ? microsoft.find((c) => c.href === msBusy) : undefined
  const msBusyError = (c: CalendarInfo): string | undefined => {
    const ref = parseMsHref(c.href)
    const account = ref?.id ? msAccounts.find((a) => a.id === ref.ms) : undefined
    if (!ref?.id || !account) return undefined
    return (
      (account.busy?.[ref.id] && msBusyStatus[msBusySourceId(ref.ms, ref.id)]?.error) ||
      (account.busyInto?.[ref.id] && msBusyStatus[msBusyIntoId(ref.ms, ref.id)]?.error) ||
      undefined
    )
  }
  // Microsoft accounts' calendars: alone in an account's hub, else those shown with the server in an account's hub, else those shown with the server
  const msSection = microsoft.filter((c) => ms.accounts.includes(c.source?.id ?? '')).length > 0 && (
    <CalendarGroup accountId={accountId} id="microsoft" title="Microsoft">
      {microsoft
        .filter((c) => ms.accounts.includes(c.source?.id ?? ''))
        .map((c) => {
          const problem = msBusyError(c)
          return (
            <Fragment key={c.href}>
              {item(c, c.writable ? '' : t('sidebar.readOnly'), () => setMsBusy(c.href))}
              {problem && (
                <p className="cal-side-note error" title={problem}>
                  {t('sidebar.busyFailed', { error: problem })}
                </p>
              )}
            </Fragment>
          )
        })}
      {msErrors && <p className="cal-side-note error">{msErrors}</p>}
    </CalendarGroup>
  )
  // Outside the list, which folds away
  const msDialog = msEditing && (
    <MsBusyDialog accountId={accountId} calendar={msEditing} onClose={() => setMsBusy(null)} />
  )
  if (ms.onlyMs)
    return (
      <>
        {msDialog}
        {msSection || (msErrors ? <p className="cal-side-note error">{msErrors}</p> : null)}
      </>
    )
  if (!calendars)
    return (
      <>
        {error && <p className="cal-side-note">{error}</p>}
        {msDialog}
        {msSection}
      </>
    )
  const colored = coloring && calendars?.find((c) => c.href === coloring.href)
  return (
    <>
      {colored && (
        <Popover
          anchor={coloring.anchor}
          onClose={() => setColoring(null)}
          className="popover cal-color-menu"
        >
          <div className="smart-picker-title">{t('sidebar.colorOf', { name: colored.name })}</div>
          <ColorPicker
            colors={CALENDAR_COLORS}
            value={colored.color}
            onChange={(color) => setCalendarColor(accountId, colored.href, color)}
          />
        </Popover>
      )}
      {settings && (
        <CalendarSettingsDialog accountId={accountId} href={settings} onClose={() => setSettings(null)} />
      )}
      {creating && <NewCalendarDialog accountId={accountId} onClose={() => setCreating(false)} />}
      <CalendarGroup
        accountId={accountId}
        id="mine"
        title={t('sidebar.mine')}
        action={
          changes && (
            <button
              className="mini-btn"
              title={t('calendar.manage.newTitle')}
              aria-label={t('calendar.manage.newTitle')}
              onClick={() => setCreating(true)}
            >
              <Plus size={14} />
            </button>
          )
        }
      >
        {own.length ? own.map((c) => item(c)) : <p className="cal-side-note">{t('sidebar.noCalendars')}</p>}
      </CalendarGroup>
      {shared.length > 0 && (
        <CalendarGroup accountId={accountId} id="shared" title={t('sidebar.shared')}>
          {shared.map((c) => item(c))}
        </CalendarGroup>
      )}
      {subscriptions.length > 0 && (
        <CalendarGroup accountId={accountId} id="subscriptions" title={t('sidebar.subscriptions')}>
          {subscriptions.map((c) => item(c))}
        </CalendarGroup>
      )}
      {msDialog}
      {msSection}
      {mine.length > 0 && (
        <CalendarGroup accountId={accountId} id="other" title={t('sidebar.other')}>
          {mine.map((source) => {
            const list = external.filter((c) => c.source?.id === source.id)
            const failed = status[source.id]?.error
            const problem = failed ?? status[source.id]?.busy?.error
            return (
              <Fragment key={source.id}>
                {source.kind === 'link' ? (
                  list.length ? (
                    list.map((c) => item(c, '', () => edit(source.id)))
                  ) : (
                    <div className="cal-item-row">
                      <span className="cal-item cal-source-name">{source.name}</span>
                      <button
                        className="cal-item-edit"
                        title={t('common:settings')}
                        onClick={() => edit(source.id)}
                      >
                        <Settings2 size={13} />
                      </button>
                    </div>
                  )
                ) : (
                  <>
                    <div className="cal-item-row">
                      <span className="cal-source-name">{source.name}</span>
                      <button
                        className="cal-item-edit"
                        title={t('common:settings')}
                        onClick={() => edit(source.id)}
                      >
                        <Settings2 size={13} />
                      </button>
                    </div>
                    {list.map((c) => item(c, ''))}
                  </>
                )}
                {problem && (
                  <p className="cal-side-note error" title={problem}>
                    {failed
                      ? t('sidebar.checkFailed', { error: problem })
                      : t('sidebar.busyFailed', { error: problem })}
                  </p>
                )}
              </Fragment>
            )
          })}
        </CalendarGroup>
      )}
    </>
  )
}

/**
 * A group of calendars under a heading that folds it away, remembered per server. Only the list
 * folds: the calendars' events still show.
 */
function CalendarGroup({
  accountId,
  id,
  title,
  action,
  children
}: {
  accountId: string
  id: string
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  const folded = usePrefs((s) => !!s.calendarGroupsFolded[accountId]?.includes(id))
  const toggle = (): void => {
    const prefs = usePrefs.getState()
    const list = prefs.calendarGroupsFolded[accountId] ?? []
    prefs.set({
      calendarGroupsFolded: {
        ...prefs.calendarGroupsFolded,
        [accountId]: folded ? list.filter((x) => x !== id) : [...list, id]
      }
    })
  }
  return (
    <div className={`cal-section${folded ? ' folded' : ''}`}>
      <div className="cal-section-title with-action">
        <button className="cal-section-toggle" aria-expanded={!folded} onClick={toggle}>
          {folded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          <span>{title}</span>
        </button>
        {action}
      </div>
      {!folded && children}
    </div>
  )
}

/** The next event with a call today */
function NextUp({ accountId }: { accountId: string }) {
  useMinuteTick()
  useCalendar((s) => s.accounts[accountId]?.upcoming)
  const next = upcomingEvents(accountId).find(
    (e) => e.talkToken && !e.allDay && isSameDay(e.start, Date.now())
  )
  if (!next) return null
  return (
    <div className="cal-next" onClick={() => openEvent(accountId, next)}>
      <span className="cal-next-when">{whenText(next)}</span>
      <span className="cal-next-row">
        <b>{next.title}</b>
        <JoinButton accountId={accountId} event={next} />
      </span>
    </div>
  )
}

function useMinuteTick(): void {
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
}

function whenText(e: CalendarEvent): string {
  const now = Date.now()
  if (e.start <= now) return t('calendar:sidebar.nowUntil', { time: formatTime(e.end) })
  const minutes = Math.round((e.start - now) / 60_000)
  return minutes < 60
    ? t('calendar:sidebar.inMinutes', { count: minutes, time: formatTime(e.start) })
    : t('calendar:sidebar.nextToday', { time: formatTime(e.start) })
}

function JoinButton({ accountId, event }: { accountId: string; event: CalendarEvent }) {
  const { t } = useTranslation('calendar')
  const inIt = useCall((s) => s.active?.accountId === accountId && s.active.token === event.talkToken)
  if (inIt) return <span className="cal-in-call">{t('sidebar.inCall')}</span>
  return (
    <button
      className="cal-join"
      onClick={(e) => {
        e.stopPropagation()
        joinEventCall(accountId, event)
      }}
    >
      <Video size={13} /> {t('sidebar.join')}
    </button>
  )
}

const STRIP_BEFORE = 10 * 60_000

/** At most this many meetings at once in the strip; more say how many more */
const STRIP_MAX = 3

/**
 * In the chat sidebar: the meetings with a call from 10 minutes before they start until they end, each
 * its own strip (two meetings at the same time both show).
 */
export function MeetingStrip({ accountId }: { accountId: string }) {
  const { t } = useTranslation('calendar')
  useMinuteTick()
  useCalendar((s) => s.accounts[accountId]?.upcoming)
  const enabled = usePrefs((s) => s.meetingStrip)
  const callToken = useCall((s) => (s.active?.accountId === accountId ? s.active.token : null))
  if (!enabled) return null
  const now = Date.now()
  const seen = new Set<string>()
  const due = upcomingEvents(accountId).filter((e) => {
    const on =
      e.talkToken &&
      !e.allDay &&
      e.myAnswer !== 'DECLINED' &&
      e.start - STRIP_BEFORE <= now &&
      now < e.end &&
      e.talkToken !== callToken &&
      // The same meeting in two calendars shows once
      !seen.has(e.talkToken)
    if (on) seen.add(e.talkToken!)
    return on
  })
  if (!due.length) return null
  return (
    <>
      {due.slice(0, STRIP_MAX).map((e) => (
        <MeetingStripRow key={e.id} accountId={accountId} next={e} now={now} />
      ))}
      {due.length > STRIP_MAX && (
        <div className="meeting-strip-more">{t('sidebar.stripMore', { count: due.length - STRIP_MAX })}</div>
      )}
    </>
  )
}

function MeetingStripRow({ accountId, next, now }: { accountId: string; next: CalendarEvent; now: number }) {
  const { t } = useTranslation('calendar')
  return (
    <div
      className="meeting-strip"
      title={t('sidebar.showInCalendar')}
      onClick={() => {
        showCalendar(accountId, true)
        openEvent(accountId, next)
      }}
    >
      <div>
        <b>
          {next.start > now
            ? t('sidebar.stripIn', {
                title: next.title,
                count: Math.max(1, Math.round((next.start - now) / 60_000))
              })
            : t('sidebar.stripNow', { title: next.title })}
        </b>
        <span>
          {formatTime(next.start)}–{formatTime(next.end)}
          {next.attendees.length > 0 && ` · ${t('sidebar.invited', { count: next.attendees.length })}`}
        </span>
      </div>
      <JoinButton accountId={accountId} event={next} />
    </div>
  )
}
