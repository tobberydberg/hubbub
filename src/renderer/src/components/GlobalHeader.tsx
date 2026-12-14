import { AlarmClock, CalendarOff, Moon, Plus, Settings, Smile, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFocus } from '@renderer/sync/focus'
import { formatUntil, STATUS_LABEL } from '@renderer/lib/status'
import { serverHasUserStatus } from '@renderer/lib/server-parts'
import { hasFeature, setApp, useActiveAccount } from '@renderer/store/app'
import { setUserStatus } from '@renderer/sync/actions'
import { clearOwnStatusMessage, refreshOwnStatus } from '@renderer/sync/status'
import { absentToday, loadOwnAbsence } from '@renderer/sync/absence'
import { STATUS_CHOICES } from './modals/StatusModal'
import { Avatar } from './common/Avatar'
import { NotificationCenter } from './NotificationCenter'
import { DownloadsButton } from './Downloads'
import { PendingChangesButton } from './common/PendingChanges'
import { anchorFrom, Menu, MenuItem, MenuSeparator, useMenuState } from './common/Menu'
import { GlobalSearch } from './GlobalSearch'
import { SidebarToggleButton } from './sidebar/SidebarToggle'
import { NewInTopBar } from './sidebar/NewActions'
import { dateLocale } from '@renderer/lib/locale'

export function GlobalHeader() {
  const { t } = useTranslation()
  const account = useActiveAccount()
  const menu = useMenuState()

  return (
    <header className="global-header">
      {/* Right after the window's buttons on macOS, at the far left elsewhere; as wide as the right side,
          so the search stays in the middle. The part's New button joins it while the sidebar is hidden. */}
      <div className="gh-left">
        <SidebarToggleButton />
        <NewInTopBar />
      </div>
      <div className="gh-search">{account && <GlobalSearch key={account.info.id} account={account} />}</div>
      <div className="gh-right">
        <FocusChip />
        <PendingChangesButton />
        <DownloadsButton />
        <NotificationCenter />
        <button
          className="gh-icon-btn"
          title={t('settings')}
          onClick={() => setApp({ modal: { type: 'settings' } })}
        >
          <Settings size={18} />
        </button>
        {account && (
          <button
            className="gh-icon-btn"
            title={[
              account.user?.displayname,
              account.ownStatus?.message &&
                `${account.ownStatus.icon ?? ''} ${account.ownStatus.message}`.trim()
            ]
              .filter(Boolean)
              .join(' · ')}
            onClick={(e) => {
              menu.open(anchorFrom(e.currentTarget, 'right'), true)
              void refreshOwnStatus(account.info.id)
              void loadOwnAbsence(account.info.id)
            }}
          >
            <Avatar
              accountId={account.info.id}
              userId={account.user?.id ?? account.info.userId}
              name={account.info.displayName}
              size={24}
              status={account.userStatus ?? null}
            />
          </button>
        )}
      </div>

      {menu.state && account && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          <div className="menu-user">
            <Avatar
              accountId={account.info.id}
              userId={account.user?.id ?? account.info.userId}
              name={account.info.displayName}
              size={36}
            />
            <div>
              <div className="mu-name">{account.user?.displayname ?? account.info.displayName}</div>
              <div className="mu-sub">@{account.user?.id ?? account.info.userId}</div>
            </div>
          </div>
          {/* Your status needs the User status app, not Talk */}
          {serverHasUserStatus(account) && (
            <>
              <div className="menu-custom-status">
                <button
                  className="mcs-open"
                  onClick={() => {
                    menu.close()
                    setApp({ modal: { type: 'status', accountId: account.info.id } })
                  }}
                >
                  <span className="mcs-icon">{account.ownStatus?.icon || <Smile size={18} />}</span>
                  {account.ownStatus?.message ? (
                    <span className="mcs-text">
                      <span className="mcs-message">{account.ownStatus.message}</span>
                      {account.ownStatus.clearAt ? (
                        <span className="mcs-until">{formatUntil(account.ownStatus.clearAt)}</span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="mcs-text placeholder">{t('header.setCustomStatus')}</span>
                  )}
                </button>
                {(account.ownStatus?.message || account.ownStatus?.icon) && (
                  <button
                    className="icon-btn small"
                    title={t('header.clearStatusMessage')}
                    onClick={() => void clearOwnStatusMessage(account.info.id)}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <MenuSeparator />
              {STATUS_CHOICES.filter((s) => s.value !== 'busy' || account.canBeBusy).map((s) => (
                <MenuItem
                  key={s.value}
                  icon={s.icon}
                  label={STATUS_LABEL[s.value] ?? s.value}
                  checked={account.userStatus === s.value}
                  onClick={() => {
                    menu.close()
                    void setUserStatus(account.info.id, s.value)
                  }}
                />
              ))}
            </>
          )}
          {
            <MenuItem
              icon={<CalendarOff size={18} />}
              label={
                account.ownAbsence ? (
                  <span className="menu-ooo">
                    {t('header.outOfOffice')}
                    <span className="menu-ooo-when">
                      {absentToday(account.ownAbsence)
                        ? t('header.absentNow', { last: shortDay(account.ownAbsence.lastDay) })
                        : t('header.absentFrom', {
                            first: shortDay(account.ownAbsence.firstDay),
                            last: shortDay(account.ownAbsence.lastDay)
                          })}
                    </span>
                  </span>
                ) : (
                  t('header.setOutOfOffice')
                )
              }
              onClick={() => {
                menu.close()
                setApp({ modal: { type: 'out-of-office', accountId: account.info.id } })
              }}
            />
          }
          <MenuSeparator />
          {hasFeature(account, 'remind-me-later') && (
            <MenuItem
              icon={<AlarmClock size={18} />}
              label={t('header.upcomingReminders')}
              onClick={() => {
                menu.close()
                setApp({ rhs: { type: 'reminders', accountId: account.info.id } })
              }}
            />
          )}
          <MenuItem
            icon={<Settings size={18} />}
            label={t('header.serverSettings')}
            onClick={() => {
              menu.close()
              setApp({ modal: { type: 'server-settings', accountId: account.info.id } })
            }}
          />
          <MenuItem
            icon={<Plus size={18} />}
            label={t('header.addAnotherServer')}
            onClick={() => {
              menu.close()
              setApp({ modal: { type: 'add-server' } })
            }}
          />
        </Menu>
      )}
    </header>
  )
}

/** "Wed 3 Dec" for a yyyy-mm-dd day */
function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  })
}

/** While it's focus time: why, and how much is held back */
function FocusChip() {
  const { t } = useTranslation()
  const reason = useFocus((s) => s.reason)
  const held = useFocus((s) => Object.values(s.missed.chat).reduce((a, b) => a + b, 0) + s.missed.mail)
  if (!reason) return null
  return (
    <button
      className="gh-focus"
      title={held ? t('header.focus.titleHeld', { reason, held }) : t('header.focus.title', { reason })}
      onClick={() => setApp({ modal: { type: 'settings', tab: 'notifications', section: 'focus' } })}
    >
      <Moon size={14} /> {t('header.focus.chip')}
      {held ? ` · ${held}` : ''}
    </button>
  )
}
