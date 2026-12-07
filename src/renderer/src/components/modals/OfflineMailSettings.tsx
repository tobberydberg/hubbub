import { useEffect, useState } from 'react'
import type { MailOfflineKeep } from '@renderer/lib/mail-offline'
import { formatBytes } from '@renderer/lib/messages'
import { showToast, useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { clearOfflineMail } from '@renderer/sync/mail-offline'
import { dateLocale } from '@renderer/lib/locale'

// Settings → Mail → Offline: how much mail is kept on this computer to read offline (texts, and attachments up to
// 2 MB; never encrypted mail, never Junk and Trash), how much room it takes, and clearing it. The Outbox
// and the changes made offline stay whatever is chosen here.

const CHOICES: { value: MailOfflineKeep; label: string }[] = [
  { value: 7, label: 'The last 7 days' },
  { value: 30, label: 'The last 30 days' },
  { value: 90, label: 'The last 90 days' },
  { value: 'all', label: 'All mail' },
  { value: 'off', label: 'Off' }
]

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

  // Asked here, in place: a dialog would close Settings
  const [asking, setAsking] = useState(false)
  const clear = async (): Promise<void> => {
    setAsking(false)
    await clearOfflineMail(order)
    setStamp(Date.now())
    showToast('The mail kept offline is cleared')
  }

  return (
    <div className="offline-mail-settings">
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">Keep mail for offline reading</div>
          <div className="sr-sub">
            The messages of every folder but Junk and Trash, with attachments up to 2 MB, so you can read and
            search them without a connection. Encrypted mail is never kept.
          </div>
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
            <option key={String(c.value)} value={String(c.value)}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">Kept on this computer</div>
          <div className="sr-sub">
            {!usage
              ? 'Counting…'
              : usage.mail
                ? `${formatBytes(usage.mail)} of mail: ${usage.messages.toLocaleString(dateLocale())} ${usage.messages === 1 ? 'message' : 'messages'}${usage.files ? ` and ${usage.files.toLocaleString(dateLocale())} ${usage.files === 1 ? 'attachment' : 'attachments'}` : ''}.`
                : 'No mail is kept.'}
            {usage?.other
              ? ` Calendars, tasks and notes, and what waits to be sent: ${formatBytes(usage.other)}.`
              : ''}
          </div>
        </div>
        {asking ? (
          <div className="offline-clear-ask">
            <button className="btn btn-danger small" onClick={() => void clear()}>
              Clear
            </button>
            <button className="btn btn-tertiary small" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="btn btn-tertiary small" disabled={!usage?.mail} onClick={() => setAsking(true)}>
            Clear offline data
          </button>
        )}
      </div>
      {asking && (
        <p className="help offline-clear-help">
          The messages and attachments kept on this computer go. Mail sent offline (the Outbox) and changes
          waiting to be sent stay. Mail is kept again as you read it, and in the background.
        </p>
      )}
    </div>
  )
}
