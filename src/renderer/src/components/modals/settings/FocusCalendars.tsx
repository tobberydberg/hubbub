import { useTranslation } from 'react-i18next'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { focusKindOf } from '@renderer/lib/focus-calendars'
import { useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { calendarOn } from '@renderer/sync/calendar-access'
import { setFocusCounts, useFocusCounts } from '@renderer/sync/focus-calendars'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings → Notifications → Focus time, under "In meetings": which calendars start focus time, each
// server's (its own, those shared with you, subscriptions, those added from elsewhere and Microsoft's),
// with a switch each. The same switch is in each calendar's settings. With "In meetings" off they're shown
// but can't be changed.

const NONE: CalendarInfo[] = []

export function FocusCalendars() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const busy = usePrefs((s) => s.focusBusy)
  // Servers whose calendar Hubbub uses
  usePrefs((s) => s.calendarAccess)
  const servers = order.filter(calendarOn)
  return (
    <>
      <Row
        title={t('focus.calendars.title')}
        sub={busy ? t('focus.calendars.sub') : t('focus.calendars.off')}
      >
        {null}
      </Row>
      <div className={`focus-calendars${busy ? '' : ' off'}`}>
        {servers.map((id) => (
          <ServerCalendars key={id} accountId={id} named={servers.length > 1} />
        ))}
      </div>
    </>
  )
}

function ServerCalendars({ accountId, named }: { accountId: string; named: boolean }) {
  const { t } = useTranslation('settings')
  const server = useApp((s) => s.accounts[accountId]?.info.label ?? accountId)
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars) ?? NONE
  const external = useCalendar((s) => s.accounts[accountId]?.external) ?? NONE
  const microsoft = useCalendar((s) => s.accounts[accountId]?.microsoft) ?? NONE
  const hidden = usePrefs((s) => s.hiddenCalendars[accountId])
  // As the calendar's sidebar lists them
  const kinds = ['own', 'shared', 'subscription', 'outside', 'microsoft']
  const all = [...calendars, ...external, ...microsoft].sort(
    (a, b) => kinds.indexOf(focusKindOf(a)) - kinds.indexOf(focusKindOf(b))
  )
  return (
    <>
      {named && <div className="focus-calendars-server">{server}</div>}
      {all.length === 0 && <p className="help">{t('focus.calendars.none')}</p>}
      {all.map((c) => (
        <CalendarRow key={c.href} accountId={accountId} calendar={c} hidden={!!hidden?.includes(c.href)} />
      ))}
    </>
  )
}

function CalendarRow({
  accountId,
  calendar: c,
  hidden
}: {
  accountId: string
  calendar: CalendarInfo
  hidden: boolean
}) {
  const { t } = useTranslation('settings')
  const busy = usePrefs((s) => s.focusBusy)
  const on = useFocusCounts(accountId, c.href)
  const kind = focusKindOf(c)
  const what =
    kind === 'outside'
      ? // A link is named as its source is
        c.source && c.source.name !== c.name
        ? t('focus.calendars.outside', { source: c.source.name })
        : t('focus.calendars.outsideAlone')
      : kind === 'microsoft'
        ? t('focus.calendars.microsoft', { account: c.source?.name ?? '' })
        : kind === 'subscription'
          ? t('focus.calendars.subscription')
          : kind === 'shared'
            ? t('focus.calendars.shared', { owner: c.sharedBy })
            : undefined
  const sub = [what, hidden ? t('focus.calendars.hidden') : undefined].filter(Boolean).join(' · ')
  return (
    <div className="setting-row focus-calendar">
      <span className="focus-calendar-swatch" style={{ background: c.color }} />
      <div className="sr-label">
        <div className="sr-name">{c.name}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      <Toggle
        on={on}
        disabled={!busy}
        label={t('focus.calendars.of', { name: c.name })}
        onChange={(v) => setFocusCounts(accountId, c.href, v)}
      />
    </div>
  )
}
