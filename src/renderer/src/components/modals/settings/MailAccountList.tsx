import { useContext, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailAccountInfo, MailQuota } from '@shared/mail'
import { homeServer, mailAccountRows, leftOutOfUnified, type MailAccountRow } from '@renderer/lib/mail-added'
import { quotaLevel, quotaPercent } from '@renderer/lib/mail-quota'
import { formatBytes } from '@renderer/lib/messages'
import { useApp } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf } from '@renderer/sync/mail'
import { setMailAccountName } from '@renderer/sync/mail-accounts'
import {
  moveAccount,
  removeAccount,
  setInUnified,
  setShownIn,
  settingsSaved
} from '@renderer/sync/mail-added'
import { Modal, Toggle } from '../../common/Modal'
import { QuotaBar } from '../../mail/MailQuota'
import { AddMailAccount, KindBadge } from './AddMailAccount'
import { ImapSettingsForm } from './MailAccountSettings'
import { NameInput } from './MailListSettings'
import { Row, SettingsNavContext } from './ui'

// Settings → Mail → Accounts and names: every mail account Hubbub shows, on one page: each server's own
// (Nextcloud Mail's accounts, or its mail server), its Microsoft accounts and the ones added in Hubbub,
// with + Add mail account. Each opens to its name, whether it's in All inboxes, and for an added one where
// it shows, its server settings and sender addresses, its place in the list, and removing it.

/** Each server's own mail accounts: as Mail has them, else read for this */
function useOwnAccounts(): Record<string, MailAccountInfo[]> {
  const order = useApp((s) => s.accountOrder)
  const shown = useMail((s) => s.accounts)
  const [read, setRead] = useState<Record<string, MailAccountInfo[]>>({})
  useEffect(() => {
    let current = true
    for (const id of order) {
      if (shown[id]?.accounts) continue
      void backendOf(id)
        .accounts()
        .then((list) => current && setRead((r) => ({ ...r, [id]: list })))
        .catch(() => undefined)
    }
    return () => {
      current = false
    }
  }, [order, shown])
  const out: Record<string, MailAccountInfo[]> = {}
  for (const id of order) out[id] = shown[id]?.accounts ?? read[id] ?? []
  return out
}

export function MailAccountList() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const own = useOwnAccounts()
  const microsoft = useMicrosoft((s) => s.accounts)
  const added = usePrefs((s) => s.mailAdded)
  const names = usePrefs((s) => s.mailAccountNames)
  const sources = usePrefs((s) => s.mailInvitationSource)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const rows = mailAccountRows({
    order,
    own: Object.fromEntries(
      order.map((id) => [id, { kind: sources[id] ?? 'nextcloud', accounts: own[id] ?? [] }])
    ),
    microsoft: microsoft
      .filter((a) => a.parts.mail)
      .map((a) => ({ id: a.id, email: a.email, serverId: a.serverId })),
    added,
    names
  })
  return (
    <>
      <div className="mail-acct-list">
        {!rows.length && <p className="imap-note">{t('mailAccounts.none')}</p>}
        {rows.map((r) => (
          <AccountRow
            key={r.key}
            row={r}
            open={open === r.key}
            onToggle={() => setOpen((o) => (o === r.key ? null : r.key))}
          />
        ))}
      </div>
      <button className="btn btn-primary mail-acct-add" onClick={() => setAdding(true)}>
        <Plus size={15} /> {t('mailAccounts.add')}
      </button>
      {adding && <AddMailAccount onClose={() => setAdding(false)} />}
    </>
  )
}

function AccountRow({ row, open, onToggle }: { row: MailAccountRow; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const server = row.serverId ? servers[row.serverId]?.info.label : undefined
  const title = row.name || row.email || t(`mailAccounts.kind.${row.kind}`)
  const sub = [
    row.name ? row.email : '',
    t(`mailAccounts.kind.${row.kind}`),
    order.length > 1 && server ? t('mailAccounts.onServer', { server }) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className={`mail-acct${open ? ' open' : ''}`}>
      <button className="mail-acct-head" aria-expanded={open} onClick={onToggle}>
        <KindBadge kind={row.kind} />
        <span className="mail-acct-name">
          <span className="sr-title">{title}</span>
          <span className="sr-sub">{sub}</span>
        </span>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open && <AccountOptions row={row} />}
    </div>
  )
}

function AccountOptions({ row }: { row: MailAccountRow }) {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const added = usePrefs((s) => s.mailAdded)
  const skip = usePrefs((s) => s.mailUnifiedSkip)
  const go = useContext(SettingsNavContext)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const a = row.added
  const at = a ? added.findIndex((x) => x.id === a.id) : -1
  const nameServer = row.serverId ?? order[0] ?? ''
  const inUnified = !leftOutOfUnified(row.account, row.serverId ?? '', added, skip)
  const label = row.name || row.email
  return (
    <div className="mail-acct-options">
      <Row title={t('mailList.name.title')} sub={t('mailList.name.sub')}>
        <NameInput
          key={row.name}
          initial={row.name}
          address={row.email}
          onSave={(name) => setMailAccountName(nameServer, row.account, name)}
        />
      </Row>
      <Row title={t('mailAccounts.unified')} sub={t('mailAccounts.unifiedSub')}>
        <Toggle on={inUnified} onChange={(v) => setInUnified(row.serverId, row.account, v)} />
      </Row>
      {a && order.length > 1 && (
        <div className="mail-acct-servers">
          <div className="sr-title">{t('mailAccounts.shownIn')}</div>
          <label className="mail-acct-check">
            <input type="radio" checked={!a.servers} onChange={() => setShownIn(a.id, null)} />
            {t('mailAccounts.everyServer')}
          </label>
          <label className="mail-acct-check">
            <input type="radio" checked={!!a.servers} onChange={() => setShownIn(a.id, order.slice(0, 1))} />
            {t('mailAccounts.onlyIn')}
          </label>
          {a.servers && (
            <div className="mail-acct-server-list">
              {order.map((id) => (
                <label key={id} className="mail-acct-check">
                  <input
                    type="checkbox"
                    checked={a.servers?.includes(id) ?? false}
                    onChange={(e) =>
                      setShownIn(
                        a.id,
                        e.target.checked
                          ? [...(a.servers ?? []), id]
                          : (a.servers ?? []).filter((s) => s !== id)
                      )
                    }
                  />
                  {servers[id]?.info.label ?? id}
                </label>
              ))}
              {!a.servers.length && <p className="imap-note">{t('mailAccounts.nowhere')}</p>}
            </div>
          )}
        </div>
      )}
      {a && <AddedQuota id={a.id} />}
      {a && (
        <>
          <div className="mail-acct-actions">
            <button className="btn-link" onClick={() => setSettingsOpen((o) => !o)}>
              {settingsOpen ? t('mailAccounts.hideSettings') : t('mailAccounts.serverSettings')}
            </button>
            <span className="mail-acct-spacer" />
            {added.length > 1 && (
              <>
                <button
                  className="icon-btn"
                  title={t('mailAccounts.moveUp')}
                  aria-label={t('mailAccounts.moveUp')}
                  disabled={at <= 0}
                  onClick={() => moveAccount(a.id, -1)}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  className="icon-btn"
                  title={t('mailAccounts.moveDown')}
                  aria-label={t('mailAccounts.moveDown')}
                  disabled={at < 0 || at >= added.length - 1}
                  onClick={() => moveAccount(a.id, 1)}
                >
                  <ArrowDown size={16} />
                </button>
              </>
            )}
            <button className="btn btn-tertiary small mail-acct-remove" onClick={() => setRemoving(true)}>
              <Trash2 size={14} /> {t('mailAccounts.remove')}
            </button>
          </div>
          {settingsOpen && (
            <ImapSettingsForm accountId={a.id} onSaved={(s) => settingsSaved(a.id, s.email ?? '')} />
          )}
        </>
      )}
      {!a && row.kind === 'microsoft' && (
        <p className="imap-note">
          {t('mailAccounts.microsoftHow')}{' '}
          <button className="btn-link" onClick={() => go('microsoft')}>
            {t('mailAccounts.microsoftSettings')}
          </button>
        </p>
      )}
      {!a && row.kind !== 'microsoft' && (
        <p className="imap-note">
          {t(row.kind === 'nextcloud' ? 'mailAccounts.nextcloudHow' : 'mailAccounts.imapHow')}
        </p>
      )}
      {removing && a && (
        <Modal
          title={t('mailAccounts.removeTitle', { name: label })}
          size="small"
          onClose={() => setRemoving(false)}
          footer={
            <>
              <button className="btn btn-tertiary" onClick={() => setRemoving(false)}>
                {t('common:actions.cancel')}
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  setRemoving(false)
                  void removeAccount(a.id)
                }}
              >
                {t('mailAccounts.removeConfirm')}
              </button>
            </>
          }
        >
          <p className="modal-text">{t('mailAccounts.removeText')}</p>
        </Modal>
      )}
    </div>
  )
}

/** An added account's mailbox size (a server's own accounts' show under Account, see MailQuotas) */
function AddedQuota({ id }: { id: string }) {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const added = usePrefs((s) => s.mailAdded.find((x) => x.id === id))
  const server = added ? (homeServer(added, order) ?? order[0]) : order[0]
  const [quota, setQuota] = useState<MailQuota | null | undefined>(undefined)
  useEffect(() => {
    if (!server) return
    let current = true
    const backend = backendOf(server)
    void (backend.quota ? backend.quota(id) : Promise.resolve(null))
      .catch(() => null)
      .then((q) => current && setQuota(q))
    return () => {
      current = false
    }
  }, [server, id])
  return (
    <div className="setting-row mail-quota-row">
      <div className="sr-label">
        <div className="sr-title">{t('mailQuota.title')}</div>
        <div className="sr-sub">
          {quota === undefined
            ? t('mailQuota.reading')
            : quota
              ? t('mailQuota.used', {
                  used: formatBytes(quota.used) || '0 B',
                  limit: formatBytes(quota.limit),
                  percent: quotaPercent(quota)
                })
              : t('mailQuota.unknown')}
        </div>
        {quota && quotaLevel(quota) === 'full' && (
          <div className="sr-sub mail-quota-warn">{t('mailQuota.warn')}</div>
        )}
      </div>
      {quota && <QuotaBar quota={quota} />}
    </div>
  )
}
