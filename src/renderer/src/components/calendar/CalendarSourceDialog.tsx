import { useMemo, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { t as tr } from '@renderer/i18n'
import { Cloud, Link2, Server } from 'lucide-react'
import { isUnencryptedAddress, type CalendarSourceInput, type CalendarSourceKind } from '@shared/ipc'
import { parseCalendarList } from '@renderer/lib/caldav'
import { parseCalendarObjects } from '@renderer/lib/ics-expand'
import { setApp, showToast } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { useExternal } from '@renderer/store/external'
import { usePrefs } from '@renderer/store/prefs'
import { BUSY_DAYS } from '@renderer/sync/busy-time'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { removeSource, saveSource } from '@renderer/sync/external'
import { ColorPicker } from '../common/ColorPicker'
import { Modal, Toggle } from '../common/Modal'
import { dateLocale } from '@renderer/lib/locale'

// Adding a calendar from elsewhere to a server's calendar, or changing one: a calendar link, an iCloud
// account or another CalDAV server, checked before it's saved, and optionally its busy time copied
// into a Nextcloud calendar.

const close = (): void => setApp({ modal: null })

/** Colors to pick for a calendar */
export const CALENDAR_COLORS = [
  '#b64fc8',
  '#1c58d9',
  '#3db887',
  '#e07315',
  '#d24b4e',
  '#0a8a9c',
  '#c43e8a',
  '#6b7b0c',
  '#3f4350'
]

const KINDS: { kind: CalendarSourceKind; label: () => string; icon: React.ReactNode }[] = [
  { kind: 'link', label: () => tr('calendar:source.kinds.link'), icon: <Link2 size={15} /> },
  { kind: 'icloud', label: () => 'iCloud', icon: <Cloud size={15} /> },
  { kind: 'caldav', label: () => tr('calendar:source.kinds.caldav'), icon: <Server size={15} /> }
]

type Checked = { ok: true; summary: string } | { ok: false; error: string } | null

export function CalendarSourceDialog({ accountId, sourceId }: { accountId: string; sourceId?: string }) {
  const { t } = useTranslation(['calendar', 'common'])
  const existing = useExternal((s) => s.sources.find((x) => x.id === sourceId))
  const status = useExternal((s) => (sourceId ? s.status[sourceId] : undefined))
  const calendars = useCalendar((s) => s.accounts[accountId]?.calendars)
  const targets = useMemo(
    () => (calendars ?? []).filter((c) => c.writable && !c.sharedBy && !c.subscription),
    [calendars]
  )
  const [kind, setKind] = useState<CalendarSourceKind>(existing?.kind ?? 'link')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState(existing?.username ?? '')
  const [password, setPassword] = useState('')
  const [name, setName] = useState(existing?.name ?? '')
  const [nameTouched, setNameTouched] = useState(!!existing)
  const [color, setColor] = useState(existing?.color ?? CALENDAR_COLORS[0])
  const [busyOn, setBusyOn] = useState(!!existing?.busy)
  const [busyCalendar, setBusyCalendar] = useState(existing?.busy?.calendarHref ?? '')
  const [busyTitle, setBusyTitle] = useState(() => existing?.busy?.title ?? t('source.busyDefault'))
  const [busyAllDay, setBusyAllDay] = useState(existing?.busy?.allDay ?? false)
  const [checked, setChecked] = useState<Checked>(null)
  const [working, setWorking] = useState<'check' | 'save' | 'remove' | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // An address that isn't encrypted (http) is only used when the user says so
  const [unencryptedOk, setUnencryptedOk] = useState(false)
  const unencrypted = kind !== 'icloud' && isUnencryptedAddress(url)

  const preferred = usePrefs((s) => s.defaultCalendars[accountId])
  const changes = mayChange(useCalendarAccess(accountId))
  // The calendar new events go into, unless another is chosen
  const target =
    targets.find((c) => c.href === busyCalendar) ?? targets.find((c) => c.href === preferred) ?? targets[0]
  const input = (): CalendarSourceInput => ({
    id: existing?.id,
    accountId,
    kind,
    name:
      name.trim() ||
      (kind === 'icloud'
        ? 'iCloud'
        : kind === 'caldav'
          ? url.replace(/^\w+:\/\//, '').split('/')[0]
          : t('source.private')),
    color,
    url: url.trim() || undefined,
    username: kind === 'link' ? undefined : username,
    password: password || undefined,
    busy: busyOn && target ? { calendarHref: target.href, title: busyTitle, allDay: busyAllDay } : null,
    allowUnencrypted: unencrypted && unencryptedOk
  })
  // Anything typed makes the last check out of date
  const changed =
    <T,>(set: (v: T) => void) =>
    (v: T): void => {
      set(v)
      setChecked(null)
    }

  /** What the check found, to save with (state set now reads only from the next render on) */
  const found = useRef<{ name?: string; color?: string }>({})

  const check = async (): Promise<boolean> => {
    found.current = {}
    setWorking('check')
    const res = await window.hubbub.calendarSources.test(input())
    setWorking(null)
    if (!res.ok) {
      setChecked({
        ok: false,
        error: res.error.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      })
      return false
    }
    if (res.kind === 'link') {
      const parsed = parseCalendarObjects([{ href: 'feed', ics: res.text }])
      if (!nameTouched && parsed.name) setName((found.current.name = parsed.name))
      if (!existing && parsed.color) setColor((found.current.color = parsed.color.toLowerCase()))
      const n = parsed.series.length
      setChecked({
        ok: true,
        summary: parsed.name
          ? t('source.foundNamed', { name: parsed.name, count: n })
          : t('source.found', { count: n })
      })
    } else {
      const list = parseCalendarList(res.calendarsXml, '')
      setChecked({
        ok: true,
        summary: list.length
          ? t('source.foundCalendars', { count: list.length, names: list.map((c) => c.name).join(', ') })
          : t('source.noCalendars')
      })
    }
    return true
  }

  const save = async (): Promise<void> => {
    if (!checked?.ok && !(await check())) return
    setWorking('save')
    try {
      // Checked just now: with the name and color the calendar gives itself
      await saveSource({ ...input(), ...found.current })
      close()
    } catch (err) {
      setChecked({
        ok: false,
        error: (err instanceof Error ? err.message : String(err)).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          ''
        )
      })
      setWorking(null)
    }
  }

  const remove = async (): Promise<void> => {
    if (!existing) return
    setWorking('remove')
    const { busyLeft } = await removeSource(existing.id)
    if (busyLeft) showToast(t('source.busyLeft'), 'error')
    close()
  }

  // The saved password stays with the server and user name it was given for
  const keepsPassword =
    !!existing && (kind === 'icloud' || !url.trim()) && username.trim() === (existing.username ?? '')
  const ready =
    (!unencrypted || unencryptedOk) &&
    (kind === 'link'
      ? !!(url.trim() || existing)
      : (kind === 'icloud' || !!(url.trim() || existing)) &&
        !!username.trim() &&
        !!(password || keepsPassword))
  const notEncrypted = unencrypted && (
    <div className="help warn">
      {kind === 'link' ? t('source.unencryptedLink') : t('source.unencryptedServer')}
      <label className="perm-row">
        <input type="checkbox" checked={unencryptedOk} onChange={(e) => setUnencryptedOk(e.target.checked)} />
        {t('source.useAnyway')}
      </label>
    </div>
  )

  return (
    <Modal
      title={existing ? existing.name : t('source.addTitle')}
      onClose={close}
      footer={
        confirmRemove ? (
          <>
            <span className="left help">
              {existing?.busy ? t('source.confirmRemoveBusy') : t('source.confirmRemove')}
            </span>
            <button className="btn btn-tertiary" onClick={() => setConfirmRemove(false)}>
              {t('common:actions.cancel')}
            </button>
            <button className="btn btn-danger" disabled={!!working} onClick={() => void remove()}>
              {working === 'remove' ? t('source.removing') : t('common:actions.remove')}
            </button>
          </>
        ) : (
          <>
            {existing && (
              <button
                className="btn btn-tertiary left"
                style={{ color: 'var(--error-text-color)' }}
                onClick={() => setConfirmRemove(true)}
              >
                {t('common:actions.remove')}
              </button>
            )}
            <button className="btn btn-tertiary" onClick={close}>
              {t('common:actions.cancel')}
            </button>
            <button className="btn btn-primary" disabled={!ready || !!working} onClick={() => void save()}>
              {working === 'save'
                ? t('common:status.saving')
                : existing
                  ? t('common:actions.save')
                  : t('common:actions.add')}
            </button>
          </>
        )
      }
    >
      {!existing && (
        <div className="sp-tabs src-kinds" role="tablist">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              role="tab"
              aria-selected={kind === k.kind}
              className={kind === k.kind ? 'active' : ''}
              onClick={() => {
                setKind(k.kind)
                setChecked(null)
              }}
            >
              {k.icon} {k.label()}
            </button>
          ))}
        </div>
      )}

      {kind === 'link' && (
        <div className="field">
          <label>{t('source.link')}</label>
          <input
            className="input"
            autoFocus={!existing}
            placeholder={
              existing ? t('source.linkKept', { where: existing.where }) : t('source.linkPlaceholder')
            }
            value={url}
            onChange={(e) => changed(setUrl)(e.target.value)}
          />
          {notEncrypted}
          <div className="help src-help">
            <Trans t={t} i18nKey="source.linkHelp" components={{ b: <b /> }} />{' '}
            <Trans t={t} i18nKey="calendar.source.nextcloudLink" components={{ b: <b /> }} />
            <br />
            {t('source.linkSafety')}
          </div>
        </div>
      )}

      {kind !== 'link' && (
        <>
          {kind === 'caldav' && (
            <div className="field">
              <label>{t('source.server')}</label>
              <input
                className="input"
                autoFocus={!existing}
                placeholder={
                  existing ? t('source.serverKept', { where: existing.where }) : 'https://caldav.example.com'
                }
                value={url}
                onChange={(e) => changed(setUrl)(e.target.value)}
              />
              {notEncrypted}
            </div>
          )}
          <div className="field">
            <label>{kind === 'icloud' ? t('source.appleId') : t('source.userName')}</label>
            <input
              className="input"
              autoFocus={!existing && kind === 'icloud'}
              placeholder={kind === 'icloud' ? 'name@icloud.com' : ''}
              value={username}
              onChange={(e) => changed(setUsername)(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{kind === 'icloud' ? t('source.appPassword') : t('source.password')}</label>
            <input
              className="input"
              type="password"
              placeholder={
                keepsPassword
                  ? t('source.passwordKept')
                  : existing
                    ? t('source.passwordAgain')
                    : kind === 'icloud'
                      ? 'xxxx-xxxx-xxxx-xxxx'
                      : ''
              }
              value={password}
              onChange={(e) => changed(setPassword)(e.target.value)}
            />
            <div className="help src-help">
              {kind === 'icloud' ? (
                <Trans
                  t={t}
                  i18nKey="source.icloudHelp"
                  components={{
                    go: (
                      <button
                        className="link-btn"
                        onClick={() =>
                          void window.hubbub.app.openExternal('https://account.apple.com/account/manage')
                        }
                      />
                    )
                  }}
                />
              ) : (
                t('source.serverHelp')
              )}{' '}
              {t('source.passwordSafety')}
            </div>
          </div>
        </>
      )}

      <div className="src-check">
        <button className="ev-btn light" disabled={!ready || !!working} onClick={() => void check()}>
          {working === 'check' ? t('source.checking') : t('source.check')}
        </button>
        {checked?.ok && <span className="src-ok">{checked.summary}</span>}
        {checked && !checked.ok && <span className="error-text">{checked.error}</span>}
      </div>

      <div className="field">
        <label>{t('source.name')}</label>
        <input
          className="input"
          value={name}
          placeholder={
            kind === 'icloud' ? 'iCloud' : kind === 'caldav' ? t('source.serverName') : t('source.private')
          }
          onChange={(e) => {
            setName(e.target.value)
            setNameTouched(true)
          }}
        />
        {kind !== 'link' && <div className="help">{t('source.ownNames')}</div>}
      </div>
      {kind === 'link' && (
        <div className="field">
          <label>{t('sidebar.color')}</label>
          <ColorPicker colors={CALENDAR_COLORS} value={color} onChange={setColor} />
        </div>
      )}

      <div className="src-busy">
        <div className="src-busy-head">
          <div>
            <div className="sr-title">{t('source.block')}</div>
            <div className="help">
              {t('source.blockHelp', {
                title: busyTitle.trim() || t('source.busyDefault'),
                count: BUSY_DAYS
              })}
            </div>
            {busyOn && !changes && <div className="help warn">{t('source.paused')}</div>}
          </div>
          <Toggle on={busyOn} onChange={setBusyOn} />
        </div>
        {busyOn && (
          <div className="src-busy-options">
            <label className="field-label">{t('io.into')}</label>
            {targets.length ? (
              <select
                className="input"
                value={target?.href ?? ''}
                onChange={(e) => setBusyCalendar(e.target.value)}
              >
                {targets.map((c) => (
                  <option key={c.href} value={c.href}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="error-text">{t('source.noTarget')}</p>
            )}
            <label className="field-label">{t('source.shownAs')}</label>
            <input
              className="input"
              value={busyTitle}
              maxLength={100}
              onChange={(e) => setBusyTitle(e.target.value)}
            />
            <label className="src-busy-allday">
              <input type="checkbox" checked={busyAllDay} onChange={(e) => setBusyAllDay(e.target.checked)} />
              {t('source.allDay')}
            </label>
            <div className="help">{t('source.freeHelp')}</div>
          </div>
        )}
      </div>

      {existing && status && (
        <p className={`help src-status${status.error ? ' error' : ''}`}>
          {status.error
            ? t('source.lastCheckFailed', { error: status.error })
            : status.checkedAt
              ? t('source.checked', {
                  time: new Date(status.checkedAt).toLocaleTimeString(dateLocale(), {
                    hour: '2-digit',
                    minute: '2-digit'
                  }),
                  count: status.calendars ?? 0
                })
              : t('source.notChecked')}
          {status.busy &&
            ` · ${
              status.busy.error
                ? t('sidebar.busyFailed', { error: status.busy.error })
                : t('source.busyCount', { count: status.busy.count })
            }`}
        </p>
      )}
    </Modal>
  )
}
