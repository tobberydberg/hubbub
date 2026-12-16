import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, ListChecks, Phone, Presentation } from 'lucide-react'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { activityPlaces, type ActivityPlace } from '@renderer/lib/server-parts'
import { showActivityView, showFollowUpView, showView } from '@renderer/sync/actions'
import { useMissedCalls } from '@renderer/sync/call-log'
import { dropInFollowUp } from '@renderer/sync/drops'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import { openPlace } from '@renderer/sync/file-browser'
import { useFollowUpDue } from '@renderer/sync/followup'
import { CallWidget } from '../calls/CallWidget'
import { ConnectionNotice } from '../common/Connection'
import { useDropTarget } from '../common/drop'
import { useRovingList } from '../common/roving'
import { SidebarHead } from '../sidebar/SidebarHead'
import { reviewCertificate, signInAgain } from '../sidebar/Sidebar'

// Activity's sidebar: what happened on the server (the activity feed), Follow up (what you said you'd come
// back to, counting what's due), Calls (the calls you made, took and missed, counting those missed) and a
// way to your whiteboards, which open in Files (where they are too). The left bar's Activity opens the
// place you were last (see showActivity).

const ICONS: Record<ActivityPlace, ReactNode> = {
  activity: <Activity size={18} />,
  followup: <ListChecks size={18} />,
  calls: <Phone size={18} />
}

export function ActivitySidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation()
  const account = useApp((s) => s.accounts[accountId])
  const talk = useHasTalk(accountId)
  const places = activityPlaces(
    usePrefs((s) => s.features),
    talk
  )
  const whiteboardOn = useFeature(accountId, 'whiteboard')
  const filesOn = useFeature(accountId, 'files')
  const missed = useMissedCalls(accountId)
  const due = useFollowUpDue(accountId)
  const followDrop = useDropTarget(['mail', 'message', 'file', 'person'], (item) => {
    void dropInFollowUp(accountId, item)
  })
  const roving = useRovingList({ item: '.sidebar-item', current: '.sidebar-item.active' })
  if (!account) return <aside className="sidebar" />
  const view = account.view

  const NAMES: Record<ActivityPlace, string> = {
    activity: t('apps.activity'),
    followup: t('sidebar.followUp'),
    calls: t('apps.calls')
  }
  const OPEN: Record<ActivityPlace, () => void> = {
    activity: () => showActivityView(accountId),
    followup: () => showFollowUpView(accountId),
    calls: () => showView(accountId, 'calls')
  }
  const COUNT: Record<ActivityPlace, { n: number; title: string } | null> = {
    activity: null,
    followup: due ? { n: due, title: t('sidebar.followUpDue', { count: due }) } : null,
    calls: missed ? { n: missed, title: t('rail.missedCalls', { count: missed }) } : null
  }

  return (
    <aside className="sidebar activity-sidebar" role="navigation" aria-label={t('apps.activity')}>
      <SidebarHead title={<span className="sidebar-header-title static">{account.info.label}</span>} />
      <ConnectionNotice
        account={account}
        onSignIn={() => signInAgain(account)}
        onReviewCertificate={() => void reviewCertificate(account)}
      />
      <div className="sidebar-scroll" {...roving}>
        {places.map((p) => {
          const count = COUNT[p]
          const drop = p === 'followup' ? followDrop : null
          return (
            <div
              key={p}
              className={`sidebar-item sidebar-item-static${view === p ? ' active' : ''}${count ? ' unread' : ''}${drop?.over ? ' drop-target' : ''}`}
              aria-current={view === p ? 'page' : undefined}
              onClick={OPEN[p]}
              {...drop?.props}
            >
              <span className="sidebar-item-icon">{ICONS[p]}</span>
              <span className="sidebar-item-name">{NAMES[p]}</span>
              {count && (
                <span className="sidebar-badge" title={count.title}>
                  {count.n > 99 ? '99+' : count.n}
                </span>
              )}
            </div>
          )
        })}
        {whiteboardOn && filesOn && (
          <div
            className="sidebar-item sidebar-item-static"
            onClick={() => {
              showView(accountId, 'files')
              openPlace(accountId, { kind: 'whiteboards' })
            }}
          >
            <span className="sidebar-item-icon">
              <Presentation size={18} />
            </span>
            <span className="sidebar-item-name">{t('apps.whiteboards')}</span>
          </div>
        )}
      </div>
      <CallWidget />
    </aside>
  )
}
