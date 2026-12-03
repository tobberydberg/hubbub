import { useState } from 'react'
import { Crown } from 'lucide-react'
import { setVip, useIsVip } from '@renderer/sync/vip'

// VIP: a crown to mark someone (the group "VIP" on their card in your address book), and a small crown
// next to their name where they show.

export function VipToggle({
  accountId,
  who,
  label
}: {
  accountId: string
  who: { userId?: string; email?: string; name: string }
  /** With words ("VIP") rather than the crown alone */
  label?: boolean
}) {
  const on = useIsVip(accountId, who)
  const [busy, setBusy] = useState(false)
  if (!who.userId && !who.email) return null
  return (
    <button
      className={`vip-toggle${on ? ' on' : ''}${label ? ' labelled' : ''}`}
      disabled={busy}
      title={
        on
          ? 'VIP: reaches you during focus time. Click to take it away.'
          : 'Make a VIP: their messages and mail reach you during focus time'
      }
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation()
        setBusy(true)
        void setVip(accountId, who, !on).finally(() => setBusy(false))
      }}
    >
      <Crown size={label ? 14 : 16} />
      {label && <span>{on ? 'VIP' : 'Make VIP'}</span>}
    </button>
  )
}

export function VipBadge({
  accountId,
  userId,
  email
}: {
  accountId: string
  userId?: string
  email?: string
}) {
  const on = useIsVip(accountId, { userId, email })
  if (!on) return null
  return (
    <span className="vip-badge" title="VIP">
      <Crown size={11} />
    </span>
  )
}
