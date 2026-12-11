import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CalendarInfo } from '@renderer/lib/caldav'
import { msBusySourceId } from '@renderer/lib/busy'
import { parseMsHref } from '@renderer/lib/graph-map'
import { showToast } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { msErrorText } from '@renderer/sync/microsoft'
import { setMsBusy } from '@renderer/sync/ms-busy'
import { Modal } from '../common/Modal'
import { BusySetting, busyDraft, busyOf, useBusyTarget } from './BusySetting'

// A Microsoft calendar's settings in the calendar's sidebar: its busy time copied into one of the server's
// Nextcloud calendars, as for a calendar from elsewhere.

export function MsBusyDialog({
  accountId,
  calendar,
  onClose
}: {
  accountId: string
  calendar: CalendarInfo
  onClose: () => void
}) {
  const { t } = useTranslation(['calendar', 'common'])
  const ref = parseMsHref(calendar.href)
  const ms = ref?.ms ?? ''
  const calendarId = ref?.id ?? ''
  const sourceId = msBusySourceId(ms, calendarId)
  const saved = useMicrosoft((s) => s.accounts.find((a) => a.id === ms)?.busy?.[calendarId])
  const status = useMicrosoft((s) => s.busy[sourceId])
  const [draft, setDraft] = useState(() => busyDraft(saved))
  const { target } = useBusyTarget(accountId, draft.calendarHref)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  const save = async (): Promise<void> => {
    setWorking(true)
    try {
      const { busyLeft } = await setMsBusy(ms, calendarId, busyOf(draft, target))
      if (busyLeft) showToast(t('source.busyLeft'), 'error')
      onClose()
    } catch (err) {
      setError(msErrorText(err))
      setWorking(false)
    }
  }

  return (
    <Modal
      title={calendar.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={working || !ms} onClick={() => void save()}>
            {working ? t('common:status.saving') : t('common:actions.save')}
          </button>
        </>
      }
    >
      {calendar.source && <p className="help">{t('source.msFrom', { name: calendar.source.name })}</p>}
      <BusySetting
        accountId={accountId}
        draft={draft}
        onChange={setDraft}
        freeHelp={t('source.freeHelpMs')}
      />
      {saved && status && (
        <p className={`help src-status${status.error ? ' error' : ''}`}>
          {status.error
            ? t('sidebar.busyFailed', { error: status.error })
            : t('source.busyCount', { count: status.count })}
        </p>
      )}
      {error && <p className="error-text">{error}</p>}
    </Modal>
  )
}
