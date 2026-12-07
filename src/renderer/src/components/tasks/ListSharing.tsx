import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Globe, Link, LogOut, Trash2, X } from 'lucide-react'
import { ShareType } from '@renderer/api/nextcloud'
import { sharePrincipal, type CalendarInfo, type CalendarShare } from '@renderer/lib/caldav'
import { shareKind } from '@renderer/lib/sharing'
import { setApp } from '@renderer/store/app'
import { copyText } from '@renderer/sync/actions'
import {
  leaveList,
  publishList,
  setShareAccess,
  shareList,
  showListSharing,
  subscriptionLink,
  tasksOf,
  unshareList
} from '@renderer/sync/tasks'
import { ShareIcon, ShareSearch } from '../files/SharePanel'

// Who a task list is shared with, beside its tasks: for your own list, share it with people, groups and
// teams, choose whether each may edit or only view it, stop sharing, and a public link to subscribe to;
// for one shared with you, who shared it, what you may do, and leaving it. The same sharing as in Nextcloud Tasks and Calendar (CalDAV sharing).

/** The kinds of shares calendars have: people, groups and teams */
const CALENDAR_SHARE_TYPES = [ShareType.User, ShareType.Group, ShareType.Team]

const shareTypeOf = (s: CalendarShare): number =>
  s.kind === 'user' ? ShareType.User : s.kind === 'group' ? ShareType.Group : ShareType.Team

export function ListSharing({ accountId, list }: { accountId: string; list: CalendarInfo }) {
  const { t } = useTranslation(['tasks', 'common'])
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  const shares = list.shares ?? []

  return (
    <aside className="share-panel task-sharing" aria-label={t('sharing.title')}>
      <div className="share-head">
        <div className="share-head-text">
          <div className="share-title">{t('sharing.title')}</div>
          <div className="share-file">{list.name}</div>
        </div>
        <button
          className="icon-btn"
          title={t('common:actions.close')}
          onClick={() => showListSharing(accountId, null)}
        >
          <X size={18} />
        </button>
      </div>
      <div className="share-body">
        {list.sharedBy ? (
          <SharedWithMe accountId={accountId} list={list} />
        ) : (
          <>
            {list.canShare !== false && (
              <ShareSearch
                accountId={accountId}
                itemType="principals"
                shareTypes={CALENDAR_SHARE_TYPES}
                exclude={shares.map((s) => `${shareTypeOf(s)}/${s.id}`)}
                placeholder={t('sharing.searchPlaceholder')}
                onPick={(s) => {
                  const principal = sharePrincipal(s.shareType, s.shareWith)
                  if (principal) void run(() => shareList(accountId, list, principal, s.label))
                }}
              />
            )}
            <div className="share-section-title">{t('sharing.peopleGroupsTeams')}</div>
            {shares.length === 0 ? (
              <p className="share-note">{t('sharing.notShared')}</p>
            ) : (
              shares.map((s) => (
                <div key={s.principal} className="share-row">
                  <div className="share-row-main">
                    <ShareIcon accountId={accountId} shareType={shareTypeOf(s)} who={s.id} />
                    <span className="share-row-text">
                      <span className="share-row-name">{s.name}</span>
                      <span className="share-row-sub">
                        {s.kind === 'other' ? t('sharing.share') : shareKind(shareTypeOf(s))}
                      </span>
                    </span>
                    <select
                      className="input share-access"
                      value={s.readOnly ? 'view' : 'edit'}
                      disabled={busy}
                      title={t('sharing.access')}
                      onChange={(e) =>
                        void run(() => setShareAccess(accountId, list, s, e.target.value === 'view'))
                      }
                    >
                      <option value="view">{t('sharing.viewOnly')}</option>
                      <option value="edit">{t('sharing.canEdit')}</option>
                    </select>
                    <button
                      className="icon-btn small"
                      title={t('sharing.stopWith', { name: s.name })}
                      disabled={busy}
                      onClick={() =>
                        setApp({
                          modal: {
                            type: 'confirm',
                            title: t('sharing.stopConfirmTitle', { name: s.name }),
                            body:
                              s.kind === 'user'
                                ? t('sharing.stopBodyUser', { name: s.name, list: list.name })
                                : t('sharing.stopBodyGroup', { name: s.name, list: list.name }),
                            confirmLabel: t('sharing.stopConfirm'),
                            danger: true,
                            onConfirm: () => void run(() => unshareList(accountId, list, s))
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
            {list.canPublish && <PublicLink accountId={accountId} list={list} />}
          </>
        )}
      </div>
    </aside>
  )
}

/** A list shared with you: who shared it, and what you may do with it */
function SharedWithMe({ accountId, list }: { accountId: string; list: CalendarInfo }) {
  const { t } = useTranslation('tasks')
  return (
    <>
      <div className="share-row">
        <div className="share-row-main">
          <ShareIcon accountId={accountId} shareType={ShareType.User} who={list.sharedById} />
          <span className="share-row-text">
            <span className="share-row-name">{list.sharedBy}</span>
            <span className="share-row-sub">{t('sharing.owner')}</span>
          </span>
        </div>
      </div>
      <p className="share-note">
        {list.writable
          ? t('sharing.sharedToEdit', { name: list.sharedBy })
          : t('sharing.sharedToView', { name: list.sharedBy })}{' '}
        {t('sharing.onlyOwnerChanges', { name: list.sharedBy })}
      </p>
      <button className="ev-btn light danger share-stop" onClick={() => leaveList(accountId, list)}>
        <LogOut size={15} /> {t('sharing.leave')}
      </button>
    </>
  )
}

/**
 * A link anyone can see the list's tasks with (not change them), to subscribe to in a calendar or tasks
 * app: Nextcloud's published calendars. Nextcloud Tasks has no page of its own for it.
 */
function PublicLink({ accountId, list }: { accountId: string; list: CalendarInfo }) {
  const { t } = useTranslation('tasks')
  const [busy, setBusy] = useState(false)
  const link = subscriptionLink(list)
  const make = async (): Promise<void> => {
    setBusy(true)
    if (await publishList(accountId, list, true)) {
      const made = tasksOf(accountId).lists.find((l) => l.href === list.href)
      const url = made && subscriptionLink(made)
      if (url) void copyText(url, t('sharing.linkMadeCopied'))
    }
    setBusy(false)
  }
  return (
    <>
      <div className="share-section-title with-action">
        <span>{t('sharing.publicLink')}</span>
        {!link && (
          <button className="link-btn" disabled={busy} onClick={() => void make()}>
            <Link size={14} /> {t('sharing.makeLink')}
          </button>
        )}
      </div>
      {!link ? (
        <p className="share-note">{t('sharing.noLink')}</p>
      ) : (
        <div className="share-row">
          <div className="share-row-main">
            <span className="share-icon">
              <Globe size={16} />
            </span>
            <span className="share-row-text">
              <span className="share-row-name">{t('sharing.subscriptionLink')}</span>
              <span className="share-row-sub">{t('sharing.anyoneCanSee')}</span>
            </span>
            <button
              className="icon-btn small"
              title={t('sharing.copyLink')}
              onClick={() => void copyText(link, t('sharing.linkCopied'))}
            >
              <Copy size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('sharing.deleteLink')}
              disabled={busy}
              onClick={() =>
                setApp({
                  modal: {
                    type: 'confirm',
                    title: t('sharing.deleteConfirmTitle'),
                    body: t('sharing.deleteConfirmBody', { list: list.name }),
                    confirmLabel: t('sharing.deleteConfirm'),
                    danger: true,
                    onConfirm: () => void publishList(accountId, list, false)
                  }
                })
              }
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
