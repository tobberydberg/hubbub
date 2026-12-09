import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { setApp, useApp } from '@renderer/store/app'
import { useExternal } from '@renderer/store/external'
import { mailOnlyAddresses, reloadMyAddresses } from '@renderer/sync/calendar'
import { AddAddress } from '../../calendar/AddAddress'

// Settings → Calendar: per server, calendars from elsewhere (a link, iCloud, CalDAV) shown beside its own,
// and the addresses your calendar knows as yours (invitations to them are yours).

/** Per server: calendars from elsewhere (a link, iCloud, CalDAV) shown in its calendar */
export function OtherCalendars() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = useExternal((s) => s.sources)
  const status = useExternal((s) => s.status)
  const KIND = { link: t('accounts.otherCalendars.link'), icloud: 'iCloud', caldav: 'CalDAV' }
  return (
    <>
      {order.map((id) => {
        const mine = sources.filter((s) => s.accountId === id)
        return (
          <div key={id} className="setting-row other-calendars">
            <div className="sr-label">
              {order.length > 1 && <div className="sr-title">{accounts[id]?.info.label}</div>}
              {mine.map((s) => {
                const st = status[s.id]
                return (
                  <div key={s.id} className="other-calendar">
                    <span
                      className="other-calendar-dot"
                      style={{ background: s.kind === 'link' ? s.color : undefined }}
                    />
                    <span className="other-calendar-name">{s.name}</span>
                    <span className="other-calendar-note">
                      {s.busy
                        ? t('accounts.otherCalendars.whereBusy', { kind: KIND[s.kind], where: s.where })
                        : t('accounts.otherCalendars.where', { kind: KIND[s.kind], where: s.where })}
                    </span>
                    {(st?.error || st?.busy?.error) && (
                      <span className="other-calendar-error" title={st.error ?? st.busy?.error}>
                        {st.error
                          ? t('accounts.otherCalendars.checkFailed')
                          : t('accounts.otherCalendars.busyFailed')}
                      </span>
                    )}
                    <button
                      className="ev-btn light"
                      onClick={() =>
                        setApp({ modal: { type: 'calendar-source', accountId: id, sourceId: s.id } })
                      }
                    >
                      {t('accounts.change')}
                    </button>
                  </div>
                )
              })}
              {!mine.length && <div className="sr-sub">{t('accounts.otherCalendars.none')}</div>}
              <button
                className="ev-btn light other-calendar-add"
                onClick={() => setApp({ modal: { type: 'calendar-source', accountId: id } })}
              >
                {t('accounts.otherCalendars.add')}
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}

/** Per server: the addresses your calendar knows as yours, and adding one */
export function MyAddresses() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <>
      {order.map((id) => (
        <MyAddressesFor
          key={id}
          accountId={id}
          label={order.length > 1 ? accounts[id]?.info.label : undefined}
        />
      ))}
    </>
  )
}

function MyAddressesFor({ accountId, label }: { accountId: string; label?: string }) {
  const { t } = useTranslation(['settings', 'common'])
  const [list, setList] = useState<string[]>([])
  const [adding, setAdding] = useState('')
  const reload = (): void => void reloadMyAddresses(accountId).then(setList)
  useEffect(reload, [accountId])
  const mailOnly = mailOnlyAddresses(accountId)
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adding.trim())
  return (
    <div className="setting-row my-addresses">
      <div className="sr-label">
        {label && <div className="sr-title">{label}</div>}
        <div className="my-address-list">
          {list
            .filter((a) => !mailOnly.includes(a))
            .map((a) => (
              <span key={a} className="my-address">
                {a}
              </span>
            ))}
        </div>
        {mailOnly.length > 0 && (
          <div className="my-address-mail">
            {mailOnly.map((a) => (
              <div key={a} className="my-address-mail-row">
                <span className="my-address">{a}</span>
                <span className="my-address-note">{t('accounts.addresses.alias')}</span>
                <AddAddress
                  accountId={accountId}
                  email={a}
                  label={t('accounts.addresses.addToAccount')}
                  onDone={reload}
                />
              </div>
            ))}
          </div>
        )}
        <div className="my-address-add">
          <input
            className="input"
            placeholder={t('accounts.addresses.placeholder')}
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
          />
          {valid && (
            <AddAddress
              accountId={accountId}
              email={adding.trim()}
              label={t('common:actions.add')}
              onDone={() => {
                setAdding('')
                reload()
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
