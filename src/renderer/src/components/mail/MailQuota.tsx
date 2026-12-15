import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { isAddedMail, type MailQuota } from '@shared/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { mailAccountLabel } from '@renderer/lib/mail-accounts'
import { formatBytes } from '@renderer/lib/messages'
import { fullestQuota, quotaLevel, quotaPercent, quotaShare } from '@renderer/lib/mail-quota'
import { setApp } from '@renderer/store/app'
import { useMailLabels } from '@renderer/store/mail-labels'
import { useMailAccountNames } from '@renderer/sync/mail-accounts'
import { loadQuotas, useServerMailAccounts } from '@renderer/sync/mail-labels'

// How full each mailbox is: a bar with "4.3 GB of 5 GB used" in Settings → Mail → Accounts and names, and
// at the bottom of Mail's sidebar only when one is 80% full or more (a warning from 90%).

export function QuotaBar({ quota }: { quota: MailQuota }) {
  return (
    <span className={`mail-quota-bar ${quotaLevel(quota)}`} aria-hidden>
      <span style={{ width: `${Math.min(100, quotaShare(quota) * 100)}%` }} />
    </span>
  )
}

/** Settings → Mail → Accounts and names: each mail account's mailbox size */
export function MailQuotas({ accountId }: { accountId: string }) {
  const { t } = useTranslation('settings')
  const all = useServerMailAccounts(accountId)
  // Added mail accounts' show with them in the list of every mail account (MailAccountList)
  const accounts = useMemo(() => all?.filter((a) => !isAddedMail(a.id)), [all])
  const quotas = useMailLabels((s) => s.quotas[accountId])
  const names = useMailAccountNames(accountId)
  useEffect(() => {
    if (accounts?.length) void loadQuotas(accountId, true, accounts)
  }, [accountId, accounts])
  if (!accounts?.length) return null
  return (
    <>
      {accounts.map((a) => {
        const q = quotas?.[a.id]
        const title =
          accounts.length > 1
            ? t('mailQuota.titleFor', { name: mailAccountLabel(names, a, a.id) })
            : t('mailQuota.title')
        return (
          <div key={a.id} className="setting-row mail-quota-row">
            <div className="sr-label">
              <div className="sr-title">{title}</div>
              <div className="sr-sub">
                {q === undefined
                  ? t('mailQuota.reading')
                  : q
                    ? t('mailQuota.used', {
                        used: formatBytes(q.used) || '0 B',
                        limit: formatBytes(q.limit),
                        percent: quotaPercent(q)
                      })
                    : isMsMail(a.id)
                      ? t('mailQuota.microsoft')
                      : t('mailQuota.unknown')}
              </div>
              {q && quotaLevel(q) === 'full' && (
                <div className="sr-sub mail-quota-warn">{t('mailQuota.warn')}</div>
              )}
            </div>
            {q && <QuotaBar quota={q} />}
          </div>
        )
      })}
    </>
  )
}

/** At the bottom of Mail's sidebar: the fullest mailbox, once it's 80% full */
export function SidebarQuota({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const quotas = useMailLabels((s) => s.quotas[accountId])
  const names = useMailAccountNames(accountId)
  const accounts = useServerMailAccounts(accountId)
  const fullest = fullestQuota(quotas)
  if (!fullest) return null
  const { account, quota } = fullest
  const full = quotaLevel(quota) === 'full'
  const name =
    (accounts?.length ?? 0) > 1
      ? mailAccountLabel(
          names,
          accounts?.find((a) => a.id === account),
          account
        )
      : ''
  return (
    <button
      className={`mail-side-quota${full ? ' full' : ''}`}
      title={t('quota.open')}
      onClick={() => setApp({ modal: { type: 'settings', tab: 'mail', section: 'account' } })}
    >
      <span className="mail-side-quota-text">
        {full
          ? t('quota.almostFull', { percent: quotaPercent(quota) })
          : t('quota.used', { percent: quotaPercent(quota) })}
        {name && <span className="mail-side-quota-name"> · {name}</span>}
      </span>
      <QuotaBar quota={quota} />
      <span className="mail-side-quota-size">
        {t('quota.of', { used: formatBytes(quota.used), limit: formatBytes(quota.limit) })}
      </span>
    </button>
  )
}
