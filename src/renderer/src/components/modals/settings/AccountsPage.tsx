import { Plus } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { setApp, useApp } from '@renderer/store/app'
import { KeychainWarning } from './KeychainWarning'
import { GoTo, Section } from './ui'

// Settings → Accounts: the servers you sign in to. How each part works with them is on that part's page:
// Mail's account (Nextcloud Mail or your own mail server) in Mail, calendars from elsewhere and your
// addresses in Calendar; Microsoft accounts have their own page.

export function AccountsPage() {
  const { t } = useTranslation('settings')
  return (
    <>
      <KeychainWarning />
      <Section page="accounts" id="servers">
        <Servers />
      </Section>
      <p className="help settings-see">
        <Trans
          t={t}
          i18nKey="settingsTidy.accountsSee"
          components={{
            mail: (
              <GoTo page="mail" section="account">
                {null}
              </GoTo>
            ),
            microsoft: <GoTo page="microsoft">{null}</GoTo>,
            calendar: (
              <GoTo page="calendar" section="other-calendars">
                {null}
              </GoTo>
            )
          }}
        />
      </p>
    </>
  )
}

/** The servers you're signed in to: open one's settings (name, colour, signing out), or add another */
function Servers() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <>
      {order.map((id) => {
        const a = accounts[id]
        if (!a) return null
        return (
          <div key={id} className="setting-row settings-server">
            <span className="ms-account-dot" style={{ background: a.info.color }} />
            <div className="sr-label">
              <div className="sr-title">{a.info.label}</div>
              <div className="sr-sub">
                {a.info.serverUrl.replace(/^https?:\/\//, '')} · {a.user?.displayname ?? a.info.displayName} ·{' '}
                {t(`accounts.servers.status.${a.status}`)}
              </div>
            </div>
            <button
              className="btn btn-tertiary small"
              onClick={() => setApp({ modal: { type: 'server-settings', accountId: id } })}
            >
              {t('accounts.change')}
            </button>
          </div>
        )
      })}
      <button
        className="btn btn-tertiary small settings-add"
        onClick={() => setApp({ modal: { type: 'add-server' } })}
      >
        <Plus size={14} /> {t('accounts.servers.add')}
      </button>
    </>
  )
}
