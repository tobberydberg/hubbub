import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { allBlocked, BLOCK_RULE_ID, blockedInRule, type BlockedSender } from '@renderer/lib/mail-block'
import { useApp } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { useMailRules } from '@renderer/store/mail-rules'
import { usePrefs } from '@renderer/store/prefs'
import { unblockSender } from '@renderer/sync/mail-block'
import { MsSignInAgainLine } from '../../mail/MsSignInAgain'

// Settings → Mail → Invitations and rules → Blocked senders: the addresses and domains blocked from a
// message's menu, per server, with where each block is kept and Unblock. Blocks in the server's Sieve
// script that were made elsewhere (another computer) show too, once the rules above have been read.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

export function MailBlocked() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const any = usePrefs((s) => order.some((id) => s.mailBlocked[id]?.length))
  const inScripts = useMailRules((s) =>
    order.some((id) => s.accounts[id]?.rules.some((r) => r.id === BLOCK_RULE_ID))
  )
  // Microsoft accounts signed in before Hubbub asked for Outlook's rules: a line with Sign in again
  const ms = useMicrosoft(useShallow((s) => s.accounts.filter((a) => a.parts.mail).map((a) => a.id)))
  const again = <MsSignInAgainLine ms={ms} why="rules" />
  if (!any && !inScripts)
    return (
      <>
        <p className="imap-note">{t('mailBlock.none')}</p>
        {again}
      </>
    )
  return (
    <>
      {again}
      {order.map((id) => (
        <ServerBlocked
          key={id}
          accountId={id}
          label={order.length > 1 ? servers[id]?.info.label : undefined}
        />
      ))}
    </>
  )
}

function ServerBlocked({ accountId, label }: { accountId: string; label?: string }) {
  const { t } = useTranslation(['settings', 'common'])
  const kept = usePrefs((s) => s.mailBlocked[accountId] ?? NONE)
  const rule = useMailRules((s) => s.accounts[accountId]?.rules.find((r) => r.id === BLOCK_RULE_ID))
  const list = allBlocked(kept, blockedInRule(rule))
  const [busy, setBusy] = useState<string | null>(null)
  if (!list.length) return null
  const unblock = async (b: BlockedSender): Promise<void> => {
    setBusy(`${b.account}/${b.value}`)
    await unblockSender(accountId, b)
    setBusy(null)
  }
  return (
    <>
      {label && <h4 className="settings-subhead">{label}</h4>}
      <div className="mail-prefs-list mail-blocked-list">
        {list.map((b) => (
          <div key={`${b.account}/${b.value}`} className="shortcut-row">
            <span className="shortcut-row-name">
              {b.value.startsWith('@') ? t('mailBlock.everyoneAt', { domain: b.value.slice(1) }) : b.value}
              <span className="mail-blocked-where">{t(`mailBlock.where.${b.where}`)}</span>
            </span>
            <button
              className="link-btn"
              disabled={busy === `${b.account}/${b.value}`}
              onClick={() => void unblock(b)}
            >
              {t('mailBlock.unblock')}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
