import { useState } from 'react'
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
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    await fn()
    setBusy(false)
  }
  const shares = list.shares ?? []

  return (
    <aside className="share-panel task-sharing" aria-label="Sharing">
      <div className="share-head">
        <div className="share-head-text">
          <div className="share-title">Sharing</div>
          <div className="share-file">{list.name}</div>
        </div>
        <button className="icon-btn" title="Close" onClick={() => showListSharing(accountId, null)}>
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
                placeholder="Share with people, groups or teams…"
                onPick={(s) => {
                  const principal = sharePrincipal(s.shareType, s.shareWith)
                  if (principal) void run(() => shareList(accountId, list, principal, s.label))
                }}
              />
            )}
            <div className="share-section-title">People, groups and teams</div>
            {shares.length === 0 ? (
              <p className="share-note">
                Not shared with anyone yet. Those you share it with see it in Nextcloud Tasks, on their phone
                and in Hubbub.
              </p>
            ) : (
              shares.map((s) => (
                <div key={s.principal} className="share-row">
                  <div className="share-row-main">
                    <ShareIcon accountId={accountId} shareType={shareTypeOf(s)} who={s.id} />
                    <span className="share-row-text">
                      <span className="share-row-name">{s.name}</span>
                      <span className="share-row-sub">
                        {s.kind === 'other' ? 'Share' : shareKind(shareTypeOf(s))}
                      </span>
                    </span>
                    <select
                      className="input share-access"
                      value={s.readOnly ? 'view' : 'edit'}
                      disabled={busy}
                      title="What they may do"
                      onChange={(e) =>
                        void run(() => setShareAccess(accountId, list, s, e.target.value === 'view'))
                      }
                    >
                      <option value="view">View only</option>
                      <option value="edit">Can edit</option>
                    </select>
                    <button
                      className="icon-btn small"
                      title={`Stop sharing with ${s.name}`}
                      disabled={busy}
                      onClick={() =>
                        setApp({
                          modal: {
                            type: 'confirm',
                            title: `Stop sharing with ${s.name}?`,
                            body:
                              s.kind === 'user'
                                ? `${s.name} can’t see ${list.name} any more.`
                                : `The people in ${s.name} can’t see ${list.name} any more (unless it’s shared with them another way).`,
                            confirmLabel: 'Stop sharing',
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
  return (
    <>
      <div className="share-row">
        <div className="share-row-main">
          <ShareIcon accountId={accountId} shareType={ShareType.User} who={list.sharedById} />
          <span className="share-row-text">
            <span className="share-row-name">{list.sharedBy}</span>
            <span className="share-row-sub">Owner</span>
          </span>
        </div>
      </div>
      <p className="share-note">
        {list.writable
          ? `${list.sharedBy} shared this list with you to edit: you can add, tick off and change its tasks.`
          : `${list.sharedBy} shared this list with you to view: you can see its tasks, but not change them.`}{' '}
        Only {list.sharedBy} can change who it’s shared with.
      </p>
      <button className="ev-btn light danger share-stop" onClick={() => leaveList(accountId, list)}>
        <LogOut size={15} /> Leave list
      </button>
    </>
  )
}

/**
 * A link anyone can see the list's tasks with (not change them), to subscribe to in a calendar or tasks
 * app: Nextcloud's published calendars. Nextcloud Tasks has no page of its own for it.
 */
function PublicLink({ accountId, list }: { accountId: string; list: CalendarInfo }) {
  const [busy, setBusy] = useState(false)
  const link = subscriptionLink(list)
  const make = async (): Promise<void> => {
    setBusy(true)
    if (await publishList(accountId, list, true)) {
      const made = tasksOf(accountId).lists.find((l) => l.href === list.href)
      const url = made && subscriptionLink(made)
      if (url) void copyText(url, 'Link made and copied: anyone with it can see the tasks')
    }
    setBusy(false)
  }
  return (
    <>
      <div className="share-section-title with-action">
        <span>Public link</span>
        {!link && (
          <button className="link-btn" disabled={busy} onClick={() => void make()}>
            <Link size={14} /> Make a link
          </button>
        )}
      </div>
      {!link ? (
        <p className="share-note">
          No link. A link lets anyone who has it see the tasks, without an account, and subscribe to the list
          in their calendar or tasks app. They can’t change anything.
        </p>
      ) : (
        <div className="share-row">
          <div className="share-row-main">
            <span className="share-icon">
              <Globe size={16} />
            </span>
            <span className="share-row-text">
              <span className="share-row-name">Subscription link</span>
              <span className="share-row-sub">Anyone with it can see the tasks</span>
            </span>
            <button
              className="icon-btn small"
              title="Copy the link"
              onClick={() => void copyText(link, 'Link copied: anyone with it can see the tasks')}
            >
              <Copy size={15} />
            </button>
            <button
              className="icon-btn small"
              title="Delete the link"
              disabled={busy}
              onClick={() =>
                setApp({
                  modal: {
                    type: 'confirm',
                    title: 'Delete the public link?',
                    body: `Anyone who has the link can’t see ${list.name} any more, and subscriptions to it stop.`,
                    confirmLabel: 'Delete link',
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
