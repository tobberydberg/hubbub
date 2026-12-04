import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { ShareType } from '@renderer/api/nextcloud'
import { sharePrincipal, type CalendarInfo, type CalendarShare } from '@renderer/lib/caldav'
import { shareKind } from '@renderer/lib/sharing'
import { setApp } from '@renderer/store/app'
import { setShareAccess, shareList, showListSharing, unshareList } from '@renderer/sync/tasks'
import { ShareIcon, ShareSearch } from '../files/SharePanel'

// Who a task list is shared with, beside its tasks: for your own list, share it with people, groups and
// teams, choose whether each may edit or only view it, and stop sharing; for one shared with you, who
// shared it and what you may do. The same sharing as in Nextcloud Tasks and Calendar (CalDAV sharing).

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
    </>
  )
}
