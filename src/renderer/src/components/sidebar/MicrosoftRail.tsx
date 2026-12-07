import { BookUser, Calendar, Mail } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MsAccountInfo, MsPart } from '@shared/microsoft'
import { initials } from '@renderer/lib/messages'
import { useApp } from '@renderer/store/app'
import { updateContacts } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { showView } from '@renderer/sync/actions'
import { showCalendar } from '@renderer/sync/calendar'
import { loadMail } from '@renderer/sync/mail'
import { enterHub } from '@renderer/sync/microsoft'

// Microsoft accounts shown as hubs of their own, in the left bar under the servers: each with its Mail,
// Calendar and Contacts when chosen. What they show is read with the server chosen in Settings.

const PARTS: { id: MsPart; Icon: typeof Mail; view: 'mail' | 'calendar' | 'contacts' }[] = [
  { id: 'mail', Icon: Mail, view: 'mail' },
  { id: 'calendar', Icon: Calendar, view: 'calendar' },
  { id: 'contacts', Icon: BookUser, view: 'contacts' }
]

function open(a: MsAccountInfo, part: MsPart): void {
  enterHub(a.id, () => {
    if (part === 'mail') {
      // Read again: the hub shows only its account
      showView(a.serverId, 'mail')
      void loadMail(a.serverId)
    } else if (part === 'calendar') showCalendar(a.serverId, true)
    else {
      showView(a.serverId, 'contacts')
      updateContacts(a.serverId, (c) => {
        c.filter = { kind: 'all' }
        c.open = null
        c.editing = null
      })
    }
  })
}

export function MicrosoftRail() {
  const { t } = useTranslation()
  const accounts = useMicrosoft((s) => s.accounts)
  const hub = useMicrosoft((s) => s.hub)
  const servers = useApp((s) => s.accounts)
  const view = useApp((s) => (s.activeAccountId ? s.accounts[s.activeAccountId]?.view : undefined))
  const large = usePrefs((s) => s.railLarge)
  const labels = usePrefs((s) => s.railLabels)
  const hubs = accounts.filter((a) => a.mode === 'hub' && servers[a.serverId])
  if (!hubs.length) return null
  return (
    <>
      {hubs.map((a) => {
        const active = hub === a.id
        const parts = PARTS.filter((p) => a.parts[p.id])
        return (
          <div key={a.id} className="server-slot ms-hub">
            <button
              className={`server-btn ms-hub-btn${active ? ' active' : ''}`}
              style={{ background: a.color }}
              title={`${a.name} — Microsoft (${a.email})`}
              onClick={() => parts[0] && open(a, parts[0].id)}
            >
              {initials(a.name)}
              {a.needsSignIn && <span className="ms-hub-warn" title={t('rail.msSignedOut')} />}
            </button>
            {active && (
              <div
                className={`server-modes${large ? ' large' : ''}${labels ? ' labels' : ''}`}
                role="tablist"
              >
                {parts.map((p) => {
                  const title = t(`apps.${p.view}`)
                  return (
                    <button
                      key={p.id}
                      role="tab"
                      aria-selected={view === p.view}
                      className={`server-mode${view === p.view ? ' on' : ''}`}
                      title={labels ? undefined : title}
                      aria-label={title}
                      onClick={() => open(a, p.id)}
                    >
                      <span className="server-mode-icon">
                        <p.Icon size={large ? 24 : 18} strokeWidth={1.75} />
                      </span>
                      {labels && <span className="server-mode-label">{title}</span>}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
