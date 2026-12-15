import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MailAccountInfo } from '@shared/mail'
import { mailAccountLabel } from '@renderer/lib/mail-accounts'
import { MAIL_NOTIFY_CHOICES, notifyChoice, type MailNotifyChoice } from '@renderer/lib/mail-notify'
import { useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf } from '@renderer/sync/mail'
import { hasMail } from '@renderer/sync/features'
import { useMailAccountNames } from '@renderer/sync/mail-accounts'
import { Row } from './ui'

// Settings → Notifications → What you're notified about → New mail: for each mail account (Nextcloud Mail,
// a mail server, Microsoft, accounts added to Mail), which new mail in its inbox notifies: all of it, only
// from your VIPs and replies to you, or none. Unread counts stay as they are.

export function MailNotifyAccounts() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const on = usePrefs((s) => s.mailNotify)
  if (!on) return null
  return (
    <div className="mail-notify-accounts">
      <h4 className="settings-subhead">{t('notify.mailAccounts.title')}</h4>
      {order.map((id) => (
        <ServerAccounts key={id} accountId={id} />
      ))}
    </div>
  )
}

function ServerAccounts({ accountId }: { accountId: string }) {
  const { t } = useTranslation('settings')
  const shown = useMail((s) => s.accounts[accountId]?.accounts)
  const [read, setRead] = useState<MailAccountInfo[] | null>(null)
  const names = useMailAccountNames(accountId)
  const servers = useApp((s) => s.accountOrder.length)
  const server = useApp((s) => s.accounts[accountId]?.info.label)
  const kept = usePrefs((s) => s.mailNotifyAccounts)
  // Mail not opened yet: its accounts read for this
  useEffect(() => {
    if (shown) return
    let current = true
    void hasMail(accountId)
      .then((yes) => (yes ? backendOf(accountId).accounts() : []))
      .then((list) => current && setRead(list))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, shown])
  const accounts = shown ?? read ?? []
  const choose = (account: string, choice: MailNotifyChoice): void => {
    const prefs = usePrefs.getState()
    const mine = { ...prefs.mailNotifyAccounts[accountId] }
    if (choice === 'all') delete mine[account]
    else mine[account] = choice
    prefs.set({ mailNotifyAccounts: { ...prefs.mailNotifyAccounts, [accountId]: mine } })
  }
  return (
    <>
      {accounts.map((a) => {
        const label = mailAccountLabel(names, a, a.id)
        return (
          <Row
            key={a.id}
            title={
              servers > 1 && server ? t('notify.mailAccounts.onServer', { account: label, server }) : label
            }
            sub={label !== a.email ? a.email : undefined}
          >
            <select
              className="setting-select"
              aria-label={t('notify.mailAccounts.for', { account: label })}
              value={notifyChoice(kept, accountId, a.id)}
              onChange={(e) => choose(a.id, e.target.value as MailNotifyChoice)}
            >
              {MAIL_NOTIFY_CHOICES.map((c) => (
                <option key={c} value={c}>
                  {t(`notify.mailAccounts.${c}`)}
                </option>
              ))}
            </select>
          </Row>
        )
      })}
    </>
  )
}
