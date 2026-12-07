import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MailOfflineKeep } from '@renderer/lib/mail-offline'
import { formatBytes } from '@renderer/lib/messages'
import { showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { clearOfflineMail } from '@renderer/sync/mail-offline'
import { dateLocale } from '@renderer/lib/locale'

// Settings → Mail → Offline: how much mail is kept on this computer to read offline (texts, and attachments up to
// 2 MB; never encrypted mail, never Junk and Trash), how much room it takes, and clearing it. The Outbox
// and the changes made offline stay whatever is chosen here.

const CHOICES: MailOfflineKeep[] = [7, 30, 90, 'all', 'off']

const MAIL_KINDS = ['mail-body', 'mail-file', 'mail-list']

interface Usage {
  mail: number
  messages: number
  files: number
  other: number
}

async function usageOf(accountIds: string[]): Promise<Usage> {
  const u: Usage = { mail: 0, messages: 0, files: 0, other: 0 }
  for (const id of accountIds) {
    const kinds = await window.hubbub.offline.usage(id).catch(() => ({}) as Record<string, never>)
    for (const [kind, { count, bytes }] of Object.entries(kinds)) {
      if (MAIL_KINDS.includes(kind)) u.mail += bytes
      else u.other += bytes
      if (kind === 'mail-body') u.messages += count
      if (kind === 'mail-file') u.files += count
    }
  }
  return u
}

export function OfflineMailSettings() {
  const { t } = useTranslation(['settings', 'common'])
  const keep = usePrefs((s) => s.mailOfflineKeep)
  const set = usePrefs((s) => s.set)
  const order = useApp((s) => s.accountOrder)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [stamp, setStamp] = useState(0)

  useEffect(() => {
    let alive = true
    const read = (): void => void usageOf(order).then((u) => alive && setUsage(u))
    read()
    // It changes while mail is kept ahead
    const timer = setInterval(read, 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [order, keep, stamp])

  /** "12 MB of mail: 340 messages and 12 attachments." */
  const kept = (u: Usage): string => {
    const messages = t('offlineMail.kept.messages', {
      count: u.messages,
      n: u.messages.toLocaleString(dateLocale())
    })
    const size = formatBytes(u.mail)
    if (!u.files) return t('offlineMail.kept.mail', { size, messages })
    const files = t('offlineMail.kept.attachments', {
      count: u.files,
      n: u.files.toLocaleString(dateLocale())
    })
    return t('offlineMail.kept.mailAndFiles', { size, messages, files })
  }

  // Asked here, in place: a dialog would close Settings
  const [asking, setAsking] = useState(false)
  const clear = async (): Promise<void> => {
    setAsking(false)
    await clearOfflineMail(order)
    setStamp(Date.now())
    showToast(t('offlineMail.cleared'))
  }

  return (
    <div className="offline-mail-settings">
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">{t('offlineMail.keep.title')}</div>
          <div className="sr-sub">{t('offlineMail.keep.sub')}</div>
        </div>
        <select
          className="setting-select"
          value={String(keep)}
          onChange={(e) => {
            const v = e.target.value
            set({ mailOfflineKeep: v === 'all' || v === 'off' ? v : (Number(v) as 7 | 30 | 90) })
          }}
        >
          {CHOICES.map((c) => (
            <option key={String(c)} value={String(c)}>
              {c === 'all'
                ? t('offlineMail.keep.all')
                : c === 'off'
                  ? t('offlineMail.keep.off')
                  : t('offlineMail.keep.lastDays', { count: c })}
            </option>
          ))}
        </select>
      </div>
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">{t('offlineMail.kept.title')}</div>
          <div className="sr-sub">
            {!usage ? t('offlineMail.kept.counting') : usage.mail ? kept(usage) : t('offlineMail.kept.none')}
            {usage?.other ? ` ${t('offlineMail.kept.other', { size: formatBytes(usage.other) })}` : ''}
          </div>
        </div>
        {asking ? (
          <div className="offline-clear-ask">
            <button className="btn btn-danger small" onClick={() => void clear()}>
              {t('offlineMail.clear')}
            </button>
            <button className="btn btn-tertiary small" onClick={() => setAsking(false)}>
              {t('common:actions.cancel')}
            </button>
          </div>
        ) : (
          <button className="btn btn-tertiary small" disabled={!usage?.mail} onClick={() => setAsking(true)}>
            {t('offlineMail.clearData')}
          </button>
        )}
      </div>
      {asking && <p className="help offline-clear-help">{t('offlineMail.clearHelp')}</p>}
    </div>
  )
}
