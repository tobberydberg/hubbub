import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { serverReachable } from '@renderer/sync/offline'
import { loadDeckConfig, setDeckCalendar, useDeck } from '@renderer/sync/deck'
import { loadTasks } from '@renderer/sync/tasks'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings → Calendar: whether Deck's boards show in Calendar and Tasks (each board a task list of its
// cards, over CalDAV), for each server that has Deck. It's Deck's own setting, kept on the server: the
// same switch as in Deck's settings on the web, and it counts for your phone too.

export function DeckCalendarSetting() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const withDeck = order.filter((id) => accounts[id]?.caps?.deck?.apiVersions?.includes('1.0'))
  return (
    <>
      {withDeck.map((id) => (
        <ServerDeckCalendar key={id} accountId={id} named={order.length > 1} />
      ))}
    </>
  )
}

function ServerDeckCalendar({ accountId, named }: { accountId: string; named: boolean }) {
  const { t } = useTranslation('settings')
  const label = useApp((s) => s.accounts[accountId]?.info.label ?? accountId)
  const online = useApp(() => serverReachable(accountId))
  const config = useDeck((s) => s.accounts[accountId]?.config)
  useEffect(() => {
    void loadDeckConfig(accountId)
  }, [accountId])
  return (
    <Row
      title={named ? t('deck.calendar.titleOn', { server: label }) : t('deck.calendar.title')}
      sub={online ? t('deck.calendar.sub') : t('deck.calendar.offline')}
    >
      <Toggle
        on={config?.calendar ?? true}
        disabled={!config || !online}
        onChange={(v) =>
          void setDeckCalendar(accountId, v).then((changed) => void (changed && loadTasks(accountId)))
        }
      />
    </Row>
  )
}
