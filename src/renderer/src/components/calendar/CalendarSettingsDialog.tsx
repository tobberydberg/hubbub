import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, ExternalLink, Globe, Link, Lock, LogOut, Pencil, Trash2 } from 'lucide-react'
import { ShareType } from '@renderer/api/nextcloud'
import { sharePrincipal, type CalendarInfo, type CalendarShare } from '@renderer/lib/caldav'
import { publicPageOf, subscriptionLinkOf } from '@renderer/lib/caldav-shares'
import { shareKind } from '@renderer/lib/sharing'
import { setApp, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { copyText } from '@renderer/sync/actions'
import { setCalendarColor } from '@renderer/sync/calendar'
import { mayChange, useCalendarAccess } from '@renderer/sync/calendar-access'
import { setFocusCounts, useFocusCounts } from '@renderer/sync/focus-calendars'
import {
  createCalendar,
  deleteCalendar,
  publishCalendar,
  renameCalendar,
  restoreOwnerColor,
  setCalendarShareAccess,
  shareCalendar,
  unshareCalendar
} from '@renderer/sync/calendar-manage'
import { ColorPicker } from '../common/ColorPicker'
import { Modal } from '../common/Modal'
import { ShareIcon, ShareSearch } from '../files/SharePanel'
import { CALENDAR_COLORS } from './CalendarSourceDialog'
import { FocusSetting } from './FocusSetting'

// A Nextcloud calendar's settings: a new calendar (name and color); one of your own (rename, color, who it's
// shared with and whether they may edit, a public link, delete); one shared with you (whose it is, what
// you may do, your own color for it, leave it). And for each, whether its meetings start focus time. The same as Nextcloud Calendar's, and the same sharing as
// task lists have in Tasks.

/** The kinds of shares calendars have: people, groups and teams */
const CALENDAR_SHARE_TYPES = [ShareType.User, ShareType.Group, ShareType.Team]

const shareTypeOf = (s: CalendarShare): number =>
  s.kind === 'user' ? ShareType.User : s.kind === 'group' ? ShareType.Group : ShareType.Team

/** A new calendar: its name and color */
export function NewCalendarDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { t } = useTranslation(['calendar', 'common'])
  const [name, setName] = useState('')
  const [color, setColor] = useState(CALENDAR_COLORS[1])
  const [busy, setBusy] = useState(false)
  const create = async (): Promise<void> => {
    if (!name.trim() || busy) return
    setBusy(true)
    const href = await createCalendar(accountId, name, color)
    setBusy(false)
    if (href) onClose()
  }
  return (
    <Modal
      title={t('calendar.manage.newTitle')}
      onClose={onClose}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => void create()}>
            {busy ? t('calendar.manage.creating') : t('calendar.manage.create')}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="cal-new-name">{t('calendar.manage.name')}</label>
        <input
          id="cal-new-name"
          className="input"
          autoFocus
          value={name}
          placeholder={t('calendar.manage.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void create()}
        />
      </div>
      <div className="field">
        <label>{t('sidebar.color')}</label>
        <ColorPicker colors={CALENDAR_COLORS} value={color} onChange={setColor} />
      </div>
      <p className="help">{t('calendar.manage.newHelp')}</p>
    </Modal>
  )
}

/** The settings of one of the server's calendars, by its path (as it is now, after each change) */
export function CalendarSettingsDialog({
  accountId,
  href,
  onClose
}: {
  accountId: string
  href: string
  onClose: () => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const calendar = useCalendar((s) => s.accounts[accountId]?.calendars?.find((c) => c.href === href))
  const changes = mayChange(useCalendarAccess(accountId))
  const focus = useFocusCounts(accountId, href)
  if (!calendar) return null
  const own = !calendar.sharedBy && !calendar.subscription
  return (
    <Modal
      title={calendar.name}
      onClose={onClose}
      footer={
        <button className="btn btn-primary" onClick={onClose}>
          {t('common:actions.done')}
        </button>
      }
    >
      <div className="cal-settings">
        {own && calendar.writable && changes && <NameField accountId={accountId} calendar={calendar} />}
        {calendar.sharedBy && <SharedWithMe calendar={calendar} accountId={accountId} />}
        {calendar.subscription && <p className="share-note">{t('calendar.manage.subscriptionNote')}</p>}
        {changes && (
          <div className="field">
            <label>{t('sidebar.color')}</label>
            <ColorPicker
              colors={CALENDAR_COLORS}
              value={calendar.color}
              onChange={(c) => setCalendarColor(accountId, calendar.href, c)}
            />
            {calendar.sharedBy && !calendar.federated && (
              <div className="help">
                {t('calendar.manage.colorForYou', { owner: calendar.sharedBy })}{' '}
                <button className="link-btn" onClick={() => void restoreOwnerColor(accountId, calendar)}>
                  {t('calendar.manage.ownerColor', { owner: calendar.sharedBy })}
                </button>
              </div>
            )}
          </div>
        )}
        <FocusSetting
          calendars={[calendar]}
          on={{ [href]: focus }}
          note={calendar.subscription ? t('focus.subscription') : undefined}
          onChange={(_, on) => setFocusCounts(accountId, href, on)}
          onLeave={onClose}
        />
        {own && changes && calendar.canShare && <Sharing accountId={accountId} calendar={calendar} />}
        {own && changes && calendar.canPublish && <PublicLink accountId={accountId} calendar={calendar} />}
        {changes && (own ? calendar.writable : !!calendar.sharedBy) && (
          <DeleteOrLeave accountId={accountId} calendar={calendar} onGone={onClose} />
        )}
      </div>
    </Modal>
  )
}

function NameField({ accountId, calendar }: { accountId: string; calendar: CalendarInfo }) {
  const { t } = useTranslation(['calendar', 'common'])
  const [name, setName] = useState(calendar.name)
  const [busy, setBusy] = useState(false)
  const changed = name.trim() && name.trim() !== calendar.name
  const save = async (): Promise<void> => {
    if (!changed || busy) return
    setBusy(true)
    await renameCalendar(accountId, calendar, name)
    setBusy(false)
  }
  return (
    <div className="field">
      <label htmlFor="cal-settings-name">{t('calendar.manage.name')}</label>
      <div className="cal-settings-name">
        <input
          id="cal-settings-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
        <button className="btn btn-secondary" disabled={!changed || busy} onClick={() => void save()}>
          <Pencil size={14} /> {t('calendar.manage.rename')}
        </button>
      </div>
    </div>
  )
}

/** A calendar shared with you: whose it is and what you may do with it */
function SharedWithMe({ accountId, calendar }: { accountId: string; calendar: CalendarInfo }) {
  const { t } = useTranslation('calendar')
  if (calendar.federated)
    return (
      <p className="share-note">
        {calendar.writable ? t('calendar.shared.remoteEdit') : t('calendar.shared.remoteView')}.{' '}
        {t('calendar.shared.remoteAbout')}
      </p>
    )
  return (
    <>
      <div className="share-row">
        <div className="share-row-main">
          <ShareIcon accountId={accountId} shareType={ShareType.User} who={calendar.sharedById} />
          <span className="share-row-text">
            <span className="share-row-name">{calendar.sharedBy}</span>
            <span className="share-row-sub">{t('calendar.manage.owner')}</span>
          </span>
          {!calendar.writable && (
            <span className="cal-access-badge">
              <Lock size={12} /> {t('calendar.manage.viewOnly')}
            </span>
          )}
        </div>
      </div>
      <p className="share-note">
        {calendar.writable
          ? t('calendar.manage.sharedToEdit', { owner: calendar.sharedBy })
          : t('calendar.manage.sharedToView', { owner: calendar.sharedBy })}{' '}
        {t('calendar.manage.onlyOwnerShares', { owner: calendar.sharedBy })}
      </p>
    </>
  )
}

/** Who your calendar is shared with, and sharing it with more people, groups or teams */
function Sharing({ accountId, calendar }: { accountId: string; calendar: CalendarInfo }) {
  const { t } = useTranslation(['calendar', 'common'])
  const [busy, setBusy] = useState(false)
  // New shares may view only, or edit too (Nextcloud's default is to view only)
  const [edit, setEdit] = useState(false)
  const run = async (fn: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  const shares = calendar.shares ?? []
  return (
    <div className="cal-settings-section">
      <div className="share-section-title">{t('calendar.manage.sharing')}</div>
      <div className="cal-share-add">
        <ShareSearch
          accountId={accountId}
          itemType="principals"
          shareTypes={CALENDAR_SHARE_TYPES}
          exclude={shares.map((s) => `${shareTypeOf(s)}/${s.id}`)}
          placeholder={t('calendar.manage.searchPlaceholder')}
          onPick={(s) => {
            const principal = sharePrincipal(s.shareType, s.shareWith)
            if (principal) void run(() => shareCalendar(accountId, calendar, principal, s.label, !edit))
          }}
        />
        <select
          className="input share-access"
          value={edit ? 'edit' : 'view'}
          aria-label={t('calendar.manage.newShareAccess')}
          title={t('calendar.manage.newShareAccess')}
          onChange={(e) => setEdit(e.target.value === 'edit')}
        >
          <option value="view">{t('calendar.manage.viewOnly')}</option>
          <option value="edit">{t('calendar.manage.canEdit')}</option>
        </select>
      </div>
      {shares.length === 0 ? (
        <p className="share-note">{t('calendar.manage.notShared')}</p>
      ) : (
        shares.map((s) => (
          <div key={s.principal} className="share-row">
            <div className="share-row-main">
              <ShareIcon accountId={accountId} shareType={shareTypeOf(s)} who={s.id} />
              <span className="share-row-text">
                <span className="share-row-name">{s.name}</span>
                <span className="share-row-sub">
                  {s.kind === 'other' ? t('calendar.manage.share') : shareKind(shareTypeOf(s))}
                </span>
              </span>
              <select
                className="input share-access"
                value={s.readOnly ? 'view' : 'edit'}
                disabled={busy}
                aria-label={t('calendar.manage.accessOf', { name: s.name })}
                onChange={(e) =>
                  void run(() => setCalendarShareAccess(accountId, calendar, s, e.target.value === 'view'))
                }
              >
                <option value="view">{t('calendar.manage.viewOnly')}</option>
                <option value="edit">{t('calendar.manage.canEdit')}</option>
              </select>
              <button
                className="icon-btn small"
                title={t('calendar.manage.stopWith', { name: s.name })}
                aria-label={t('calendar.manage.stopWith', { name: s.name })}
                disabled={busy}
                onClick={() =>
                  setApp({
                    modal: {
                      type: 'confirm',
                      title: t('calendar.manage.stopConfirmTitle', { name: s.name }),
                      body:
                        s.kind === 'user'
                          ? t('calendar.manage.stopBodyUser', { name: s.name, calendar: calendar.name })
                          : t('calendar.manage.stopBodyGroup', { name: s.name, calendar: calendar.name }),
                      confirmLabel: t('calendar.manage.stopConfirm'),
                      danger: true,
                      onConfirm: () => void run(() => unshareCalendar(accountId, calendar, s))
                    }
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  )
}

/** A link anyone can see the calendar with (not change it): to subscribe to, or to look at in a browser */
function PublicLink({ accountId, calendar }: { accountId: string; calendar: CalendarInfo }) {
  const { t } = useTranslation('calendar')
  const [busy, setBusy] = useState(false)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const link = subscriptionLinkOf(calendar)
  const page = publicPageOf(calendar, serverUrl)
  const make = async (): Promise<void> => {
    setBusy(true)
    if (await publishCalendar(accountId, calendar, true)) {
      const made = useCalendar
        .getState()
        .accounts[accountId]?.calendars?.find((c) => c.href === calendar.href)
      const url = made && subscriptionLinkOf(made)
      if (url) void copyText(url, t('calendar.manage.linkMadeCopied'))
    }
    setBusy(false)
  }
  return (
    <div className="cal-settings-section">
      <div className="share-section-title with-action">
        <span>{t('calendar.manage.publicLink')}</span>
        {!link && (
          <button className="link-btn" disabled={busy} onClick={() => void make()}>
            <Link size={14} /> {t('calendar.manage.makeLink')}
          </button>
        )}
      </div>
      {!link ? (
        <p className="share-note">{t('calendar.manage.noLink')}</p>
      ) : (
        <div className="share-row">
          <div className="share-row-main">
            <span className="share-icon">
              <Globe size={16} />
            </span>
            <span className="share-row-text">
              <span className="share-row-name">{t('calendar.manage.subscriptionLink')}</span>
              <span className="share-row-sub">{t('calendar.manage.anyoneCanSee')}</span>
            </span>
            <button
              className="icon-btn small"
              title={t('calendar.manage.copyLink')}
              aria-label={t('calendar.manage.copyLink')}
              onClick={() => void copyText(link, t('calendar.manage.linkCopied'))}
            >
              <Copy size={15} />
            </button>
            {page && (
              <button
                className="icon-btn small"
                title={t('calendar.manage.openPage')}
                aria-label={t('calendar.manage.openPage')}
                onClick={() => void window.hubbub.app.openExternal(page)}
              >
                <ExternalLink size={15} />
              </button>
            )}
            <button
              className="icon-btn small"
              title={t('calendar.manage.deleteLink')}
              aria-label={t('calendar.manage.deleteLink')}
              disabled={busy}
              onClick={() =>
                setApp({
                  modal: {
                    type: 'confirm',
                    title: t('calendar.manage.deleteLinkTitle'),
                    body: t('calendar.manage.deleteLinkBody', { calendar: calendar.name }),
                    confirmLabel: t('calendar.manage.deleteLink'),
                    danger: true,
                    onConfirm: () => void publishCalendar(accountId, calendar, false)
                  }
                })
              }
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Deleting your own calendar, or leaving one shared with you */
function DeleteOrLeave({
  accountId,
  calendar,
  onGone
}: {
  accountId: string
  calendar: CalendarInfo
  onGone: () => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const leave = !!calendar.sharedBy
  return (
    <div className="cal-settings-section">
      <button
        className="ev-btn light danger"
        onClick={() =>
          setApp({
            modal: {
              type: 'confirm',
              title: leave
                ? t('calendar.manage.leaveTitle', { name: calendar.name })
                : t('calendar.manage.deleteTitle', { name: calendar.name }),
              body: leave
                ? t('calendar.manage.leaveBody', { owner: calendar.sharedBy })
                : calendar.shares?.length
                  ? t('calendar.manage.deleteBodyShared')
                  : t('calendar.manage.deleteBody'),
              confirmLabel: leave ? t('calendar.manage.leave') : t('common:actions.delete'),
              danger: true,
              onConfirm: () => {
                void deleteCalendar(accountId, calendar).then((ok) => ok && onGone())
              }
            }
          })
        }
      >
        {leave ? <LogOut size={15} /> : <Trash2 size={15} />}{' '}
        {leave ? t('calendar.manage.leave') : t('calendar.manage.delete')}
      </button>
    </div>
  )
}
