import { useTranslation } from 'react-i18next'
import { initials } from '@renderer/lib/messages'
import { useMicrosoft } from '@renderer/store/microsoft'
import { hubParts, openHubPart, useHubs } from './rail-items'

// Microsoft accounts shown as hubs of their own, in the left bar with the servers: round avatars like
// theirs. Choosing one shows its Mail, Calendar and Contacts as the bar's apps (see useHubItems). What they
// show is read with the server chosen in Settings.

export function MicrosoftRail() {
  const { t } = useTranslation()
  const hub = useMicrosoft((s) => s.hub)
  const hubs = useHubs()
  if (!hubs.length) return null
  return (
    <>
      {hubs.map((a) => {
        const active = hub === a.id
        const first = hubParts(a)[0]
        const title = `${a.name} — Microsoft (${a.email})`
        return (
          <button
            key={a.id}
            className={`server-btn ms-hub-btn${active ? ' active' : ''}`}
            style={{ background: a.color }}
            title={title}
            aria-label={title}
            aria-current={active ? 'true' : undefined}
            onClick={() => first && openHubPart(a, first)}
          >
            {initials(a.name)}
            {a.needsSignIn && <span className="ms-hub-warn" title={t('rail.msSignedOut')} />}
          </button>
        )
      })}
    </>
  )
}
