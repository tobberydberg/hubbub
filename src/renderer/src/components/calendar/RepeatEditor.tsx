import { useTranslation } from 'react-i18next'
import { t as tr } from '@renderer/i18n'
import type { Repeat } from '@renderer/lib/ical-edit'
import {
  dayName,
  defaultRule,
  describeRule,
  monthName,
  ordinal,
  POSITIONS,
  positionName,
  presetOf,
  presetRule,
  WEEKDAYS,
  type Frequency,
  type RepeatRule,
  type Weekday
} from '@renderer/lib/repeat'
import { Menu, MenuItem, MenuSeparator, type Anchor } from '../common/Menu'

// How an event repeats: a menu of quick choices for the usual cases, and the full rule (every N days,
// weeks, months or years; which weekdays, days or months; until when) for the rest, below the choices.

const QUICK = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const

/** What the Repeat button says: the rule in words */
export function repeatLabel(value: Repeat, start: number): string {
  if (value === 'keep') return tr('calendar:repeat.keep')
  if (!value) return tr('calendar:repeat.none')
  return presetOf(value, start) === 'weekdays' ? tr('calendar:repeat.weekdays') : describeRule(value, start)
}

/** Whether a rule needs the full editor to be shown as it is */
export const isCustom = (value: Repeat, start: number): boolean =>
  !!value && value !== 'keep' && presetOf(value, start) === 'custom'

/** The Repeat button's menu: no repeating, the quick choices, and Custom (the full editor) */
export function RepeatMenu({
  anchor,
  value,
  start,
  custom,
  onChange,
  onCustom,
  onClose
}: {
  anchor: Anchor
  value: Repeat
  /** The event's start, which the quick choices are named after */
  start: number
  /** The full editor is open */
  custom: boolean
  onChange: (value: Repeat) => void
  /** Open (true) or close the full editor */
  onCustom: (open: boolean) => void
  onClose: () => void
}) {
  const { t } = useTranslation('calendar')
  const rule = value && value !== 'keep' ? value : null
  const preset = value === 'keep' ? 'keep' : custom ? 'custom' : presetOf(rule, start)
  const choose = (fn: () => void) => () => {
    fn()
    onClose()
  }
  return (
    <Menu anchor={anchor} onClose={onClose}>
      <MenuItem
        label={t('repeat.none')}
        checked={preset === 'none'}
        onClick={choose(() => {
          onChange(null)
          onCustom(false)
        })}
      />
      {QUICK.map((p) => (
        <MenuItem
          key={p}
          label={p === 'weekdays' ? t('repeat.weekdays') : describeRule(presetRule(p, start), start)}
          checked={preset === p}
          onClick={choose(() => {
            onChange(presetRule(p, start))
            onCustom(false)
          })}
        />
      ))}
      <MenuSeparator />
      <MenuItem
        label={t('repeat.custom')}
        checked={preset === 'custom'}
        onClick={choose(() => {
          onChange(rule ?? defaultRule('WEEKLY', start))
          onCustom(true)
        })}
      />
      {preset === 'keep' && <MenuItem label={t('repeat.keep')} checked onClick={onClose} />}
    </Menu>
  )
}

const pad = (n: number): string => String(n).padStart(2, '0')
const dateInput = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The full rule: every N days, weeks, months or years, on which days, until when */
export function RepeatEditor({
  value,
  start,
  onChange
}: {
  value: Repeat
  start: number
  onChange: (value: Repeat) => void
}) {
  const { t } = useTranslation('calendar')
  const rule = value && value !== 'keep' ? value : null
  const d = new Date(start)
  const set = (patch: Partial<RepeatRule>): void => {
    if (rule) onChange({ ...rule, ...patch })
  }
  const toggle = <T,>(list: T[], item: T): T[] =>
    list.includes(item) ? (list.length > 1 ? list.filter((x) => x !== item) : list) : [...list, item]
  if (!rule) return null

  return (
    <div className="repeat-box">
      <div className="repeat-row">
        <span>{t('repeat.every')}</span>
        <input
          className="input repeat-number"
          type="number"
          min={1}
          max={99}
          aria-label={t('repeat.interval')}
          value={rule.interval}
          onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
        />
        <select
          className="input repeat-unit"
          aria-label={t('repeat.unit')}
          value={rule.freq}
          onChange={(e) => {
            const freq = e.target.value as Frequency
            onChange({
              ...defaultRule(freq, start),
              interval: rule.interval,
              end: rule.end,
              count: rule.count,
              until: rule.until
            })
          }}
        >
          <option value="DAILY">{t('repeat.units.day', { count: rule.interval })}</option>
          <option value="WEEKLY">{t('repeat.units.week', { count: rule.interval })}</option>
          <option value="MONTHLY">{t('repeat.units.month', { count: rule.interval })}</option>
          <option value="YEARLY">{t('repeat.units.year', { count: rule.interval })}</option>
        </select>
      </div>

      {rule.freq === 'WEEKLY' && (
        <div className="repeat-row">
          <span>{t('repeat.on')}</span>
          <div className="repeat-days" role="group" aria-label={t('repeat.weekdaysGroup')}>
            {WEEKDAYS.map((w) => (
              <button
                key={w}
                className={rule.byDay.includes(w) ? 'on' : ''}
                aria-pressed={rule.byDay.includes(w)}
                title={dayName(w)}
                onClick={() => set({ byDay: toggle(rule.byDay, w) })}
              >
                {dayName(w).slice(0, 2)}
              </button>
            ))}
          </div>
        </div>
      )}

      {rule.freq === 'YEARLY' && (
        <div className="repeat-row top">
          <span>{t('repeat.in')}</span>
          <div className="repeat-months" role="group" aria-label={t('repeat.months')}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <button
                key={m}
                className={rule.byMonth.includes(m) ? 'on' : ''}
                aria-pressed={rule.byMonth.includes(m)}
                onClick={() => set({ byMonth: toggle(rule.byMonth, m) })}
              >
                {monthName(m).slice(0, 3)}
              </button>
            ))}
          </div>
        </div>
      )}

      {(rule.freq === 'MONTHLY' || rule.freq === 'YEARLY') && (
        <div className="repeat-choice">
          <label className="repeat-radio">
            <input
              type="radio"
              name="repeat-month-mode"
              checked={rule.monthMode === 'day'}
              onChange={() => set({ monthMode: 'day' })}
            />
            {rule.freq === 'YEARLY'
              ? t('repeat.onTheDay', { day: ordinal(d.getDate()) })
              : t('repeat.onTheseDays')}
          </label>
          {rule.freq === 'MONTHLY' && rule.monthMode === 'day' && (
            <div className="repeat-monthdays" role="group" aria-label={t('repeat.daysOfMonth')}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  className={rule.byMonthDay.includes(n) ? 'on' : ''}
                  aria-pressed={rule.byMonthDay.includes(n)}
                  onClick={() => set({ byMonthDay: toggle(rule.byMonthDay, n) })}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <label className="repeat-radio">
            <input
              type="radio"
              name="repeat-month-mode"
              checked={rule.monthMode === 'weekday'}
              onChange={() => set({ monthMode: 'weekday' })}
            />
            {t('repeat.onThe')}
            <select
              className="input repeat-inline"
              aria-label={t('repeat.which')}
              value={rule.setPos}
              onChange={(e) => set({ monthMode: 'weekday', setPos: Number(e.target.value) })}
            >
              {POSITIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {positionName(p.value)}
                </option>
              ))}
            </select>
            <select
              className="input repeat-inline"
              aria-label={t('repeat.weekday')}
              value={rule.weekday}
              onChange={(e) => set({ monthMode: 'weekday', weekday: e.target.value as Weekday })}
            >
              {WEEKDAYS.map((w) => (
                <option key={w} value={w}>
                  {dayName(w)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="repeat-choice">
        <span className="repeat-label">{t('repeat.ends')}</span>
        <label className="repeat-radio">
          <input
            type="radio"
            name="repeat-end"
            checked={rule.end === 'never'}
            onChange={() => set({ end: 'never' })}
          />
          {t('repeat.never')}
        </label>
        <label className="repeat-radio">
          <input
            type="radio"
            name="repeat-end"
            checked={rule.end === 'count'}
            onChange={() => set({ end: 'count' })}
          />
          {t('repeat.after')}
          <input
            className="input repeat-number"
            type="number"
            min={1}
            max={999}
            aria-label={t('repeat.numberOfTimes')}
            value={rule.count}
            onChange={(e) => set({ end: 'count', count: Math.max(1, Number(e.target.value) || 1) })}
          />
          {t('repeat.times', { count: rule.count })}
        </label>
        <label className="repeat-radio">
          <input
            type="radio"
            name="repeat-end"
            checked={rule.end === 'until'}
            onChange={() =>
              set({
                end: 'until',
                until: rule.until ?? new Date(d.getFullYear(), d.getMonth() + 3, d.getDate()).getTime()
              })
            }
          />
          {t('repeat.onDate')}
          <input
            className="input repeat-date"
            type="date"
            aria-label={t('repeat.lastDay')}
            value={rule.until !== null ? dateInput(rule.until) : ''}
            min={dateInput(start)}
            onChange={(e) => {
              const t = new Date(`${e.target.value}T00:00`).getTime()
              if (!Number.isNaN(t)) set({ end: 'until', until: t })
            }}
          />
        </label>
      </div>

      <p className="repeat-summary">{describeRule(rule, start)}</p>
    </div>
  )
}
