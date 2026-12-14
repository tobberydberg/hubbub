import { useState } from 'react'
import { Bell, CalendarPlus, Moon, Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { heldCount, heldGroups, type Held } from '@renderer/lib/focus'
import { dateLocale } from '@renderer/lib/locale'
import { setApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { clearHeld, openHeld, useFocus } from '@renderer/sync/focus'
import { Avatar } from './common/Avatar'
import { anchorFrom, Popover, type Anchor } from './common/Menu'

// The Focus chip in the top bar while it's focus time (sync/focus.ts): its left part says how much was held
// back and lists it (a conversation's messages in one row, new mail, invitations and Nextcloud's
// notifications; click one to open it); the gear opens Settings → Notifications → Focus time.

const openSettings = (): void =>
  setApp({ modal: { type: 'settings', tab: 'notifications', section: 'focus' } })

export function FocusChip() {
  const { t } = useTranslation()
  const reason = useFocus((s) => s.reason)
  const held = useFocus((s) => heldCount(s.held))
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  if (!reason) return null
  return (
    <span className={`gh-focus${anchor ? ' open' : ''}`}>
      <button
        className="gh-focus-main"
        title={t('header.focus.open', { reason })}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        // As the bell: pressing it is outside the list, which would close just before the click opens it
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => setAnchor(anchor ? null : anchorFrom(e.currentTarget, 'right'))}
      >
        <Moon size={14} /> {t('header.focus.chip')}
        {held ? ` · ${held}` : ''}
      </button>
      <button
        className="gh-focus-gear"
        title={t('header.focus.settings')}
        aria-label={t('header.focus.settings')}
        onClick={openSettings}
      >
        <Settings size={13} />
      </button>
      {anchor && <HeldList anchor={anchor} onClose={() => setAnchor(null)} />}
    </span>
  )
}

/** "14:02" today, "Mon 14:02" before */
function shortTime(ms: number, now = new Date()): string {
  const d = new Date(ms)
  const time = d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
  return d.toDateString() === now.toDateString()
    ? time
    : `${d.toLocaleDateString(dateLocale(), { weekday: 'short' })} ${time}`
}

function HeldList({ anchor, onClose }: { anchor: Anchor; onClose: () => void }) {
  const { t } = useTranslation()
  const reason = useFocus((s) => s.reason)
  const since = useFocus((s) => s.since)
  const list = useFocus((s) => s.held)
  const mentions = usePrefs((s) => s.focusMentions)
  const groups = heldGroups(list)
  const why = [
    since ? t('header.focus.since', { reason, time: shortTime(since) }) : reason,
    mentions ? t('header.focus.throughMentions') : t('header.focus.through')
  ].join(' · ')
  const open = (h: Held): void => {
    onClose()
    openHeld(h)
  }
  return (
    <Popover anchor={anchor} onClose={onClose} className="popover notif-panel focus-panel" role="dialog">
      <div className="focus-head">
        <h3>{t('header.focus.heldTitle')}</h3>
        <div className="focus-why">{why}</div>
      </div>
      <div className="notif-list">
        {list.length === 0 ? (
          <div className="notif-empty">
            <Moon size={28} />
            <p>{t('header.focus.empty')}</p>
          </div>
        ) : (
          (
            [
              ['chat', groups.chat],
              ['mail', groups.mail],
              ['other', groups.other]
            ] as const
          )
            .filter(([, rows]) => rows.length)
            .map(([group, rows]) => (
              <section key={group} className="focus-group" aria-label={t(`header.focus.groups.${group}`)}>
                <div className="focus-group-title">{t(`header.focus.groups.${group}`)}</div>
                {rows.map((h) => (
                  <HeldRow key={`${h.kind}/${h.key}`} h={h} onOpen={() => open(h)} />
                ))}
              </section>
            ))
        )}
      </div>
      <div className="focus-foot">
        <button className="notif-clear" disabled={!list.length} onClick={clearHeld}>
          {t('header.focus.clear')}
        </button>
        <button
          className="notif-clear"
          onClick={() => {
            onClose()
            openSettings()
          }}
        >
          {t('header.focus.settingsLink')}
        </button>
      </div>
    </Popover>
  )
}

function HeldRow({ h, onOpen }: { h: Held; onOpen: () => void }) {
  const { t } = useTranslation()
  const sub = h.author ? `${h.author}: ${h.text}` : h.text
  return (
    <button className="focus-row" onClick={onOpen}>
      {h.kind === 'chat' || h.kind === 'mail' ? (
        <Avatar accountId={h.accountId} name={h.title} roomToken={h.roomToken} userId={h.userId} size={32} />
      ) : (
        <span className="notif-icon">
          {h.kind === 'invitation' ? <CalendarPlus size={18} /> : <Bell size={18} />}
        </span>
      )}
      <span className="focus-row-body">
        <span className="notif-subject">{h.title}</span>
        {sub && <span className="focus-row-text">{sub}</span>}
      </span>
      <span className="focus-row-side">
        <span className="notif-time">{shortTime(h.at)}</span>
        {h.kind === 'chat' && (
          <span className="focus-row-count" title={t('focus.missed.messages', { count: h.count })}>
            {h.count}
          </span>
        )}
      </span>
    </button>
  )
}
