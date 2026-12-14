import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import type { MailIdentity } from '@shared/mail'
import type { InviteTrash } from '@renderer/lib/invitations'
import { MARK_READ_CHOICES, type MailMarkRead } from '@renderer/lib/mail-mark-read'
import { isEmail } from '@renderer/lib/mail-compose'
import { usePrefs } from '@renderer/store/prefs'
import { useApp } from '@renderer/store/app'
import { roleName } from '@renderer/lib/mail-folders'
import { UNIFIED_ROLES, unifiedRoles } from '@renderer/lib/mail-unified'
import { MailQuotedSetting } from './settings/MailQuotedSetting'
import { MailDarkSetting, MailOrderSetting } from './settings/MailReaderSettings'
import { useMail } from '@renderer/store/mail'
import { forgetMail } from '@renderer/sync/mail'
import { Toggle } from '../common/Modal'
import { More, Row } from './settings/ui'
import { AlsoInNextcloud, alsoInNextcloud, useNcSenderAddresses } from './settings/NextcloudSignatures'
import { matchNcAddress } from '@renderer/lib/mail-signature'

// Settings → Mail, for Mail itself: how messages are read and written (for all servers), large files, the
// pictures loaded for senders you trust, your templates; and (in Accounts) per mail server account the
// addresses you send from with their signatures. Everything is changed here in place: a dialog would close
// Settings.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

/** Reading: marking read, conversations, and the senders whose pictures are loaded */
export function MailReading() {
  const { t } = useTranslation(['settings', 'common'])
  const p = usePrefs()
  return (
    <>
      <Row title={t('mailFb.markRead.title')} sub={t('mailFb.markRead.sub')}>
        <select
          className="setting-select"
          value={p.mailMarkRead}
          onChange={(e) => p.set({ mailMarkRead: e.target.value as MailMarkRead })}
        >
          {MARK_READ_CHOICES.map((c) => (
            <option key={c} value={c}>
              {t(`mailFb.markRead.${c}`)}
            </option>
          ))}
        </select>
      </Row>
      <MailQuotedSetting />
      <MailOrderSetting />
      <MailDarkSetting />
      <Row title={t('mailPrefs.conversations.title')} sub={t('mailPrefs.conversations.sub')}>
        <Toggle on={p.mailConversations} onChange={(v) => p.set({ mailConversations: v })} />
      </Row>
      <Row title={t('mailPrefs.pictures.title')} sub={t('mailPrefs.pictures.sub')}>
        <span />
      </Row>
      {p.mailTrustedImages.length ? (
        <div className="mail-prefs-list">
          {p.mailTrustedImages.map((who) => (
            <div key={who} className="shortcut-row">
              <span className="shortcut-row-name">
                {who.startsWith('@') ? t('mailPrefs.pictures.everyoneAt', { domain: who.slice(1) }) : who}
              </span>
              <button
                className="link-btn danger"
                onClick={() => p.set({ mailTrustedImages: p.mailTrustedImages.filter((x) => x !== who) })}
              >
                {t('common:actions.remove')}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="imap-note">{t('mailPrefs.pictures.none')}</p>
      )}
    </>
  )
}

/**
 * All accounts, per server: the folders (Inbox, Sent, …) shown for every mail account at once, at the top
 * of Mail's sidebar when the server has two mail accounts or more
 */
export function MailUnifiedFolders() {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const chosen = usePrefs((s) => s.mailUnified)
  const choose = (id: string, roles: string[]): void => {
    const prefs = usePrefs.getState()
    const next = { ...prefs.mailUnified }
    if (roles.length) next[id] = unifiedRoles(roles)
    else delete next[id]
    prefs.set({ mailUnified: next })
  }
  return (
    <>
      {order.map((id) => {
        const roles = unifiedRoles(chosen[id])
        return (
          <div key={id}>
            <Row
              title={
                order.length > 1
                  ? t('mail.titleOnServer', {
                      title: t('mailPrefs.unified.title'),
                      server: servers[id]?.info.label
                    })
                  : t('mailPrefs.unified.title')
              }
              sub={t('mailPrefs.unified.sub')}
            >
              {/* Switched on with the Inbox */}
              <Toggle on={roles.length > 0} onChange={(v) => choose(id, v ? ['inbox'] : [])} />
            </Row>
            {roles.length > 0 && (
              <div className="mail-unified-roles">
                {UNIFIED_ROLES.map((r) => (
                  <label key={r}>
                    <input
                      type="checkbox"
                      checked={roles.includes(r)}
                      onChange={(e) =>
                        choose(id, e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))
                      }
                    />{' '}
                    {roleName(r)}
                  </label>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

/** Writing: plain text, taking back, templates; read receipts under More */
export function MailWriting() {
  const { t } = useTranslation(['settings', 'common'])
  const p = usePrefs()
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  return (
    <>
      <Row title={t('mailPrefs.plainText.title')} sub={t('mailPrefs.plainText.sub')}>
        <Toggle on={p.mailPlainText} onChange={(v) => p.set({ mailPlainText: v })} />
      </Row>
      <Row title={t('mailRead.window.title')} sub={t('mailRead.window.sub')}>
        <Toggle on={p.mailComposeWindow} onChange={(v) => p.set({ mailComposeWindow: v })} />
      </Row>
      <Row title={t('mailPrefs.undoSend.title')} sub={t('mailPrefs.undoSend.sub')}>
        <select
          className="setting-select"
          value={p.mailUndoSend}
          onChange={(e) => p.set({ mailUndoSend: Number(e.target.value) })}
        >
          <option value={0}>{t('mailPrefs.undoSend.none')}</option>
          {[5, 10, 20, 30].map((s) => (
            <option key={s} value={s}>
              {t('mailPrefs.undoSend.seconds', { count: s })}
            </option>
          ))}
        </select>
      </Row>
      <Row title={t('mailPrefs.templates.title')} sub={t('mailPrefs.templates.sub')}>
        <span />
      </Row>
      {p.mailTemplates.length ? (
        <div className="mail-prefs-list">
          {p.mailTemplates.map((tpl) =>
            renaming?.id === tpl.id ? (
              <div key={tpl.id} className="shortcut-row">
                <input
                  className="input"
                  autoFocus
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: tpl.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renaming.name.trim()) {
                      p.set({
                        mailTemplates: p.mailTemplates.map((x) =>
                          x.id === tpl.id ? { ...x, name: renaming.name.trim() } : x
                        )
                      })
                      setRenaming(null)
                    } else if (e.key === 'Escape') {
                      e.stopPropagation()
                      setRenaming(null)
                    }
                  }}
                />
                <button className="link-btn" onClick={() => setRenaming(null)}>
                  {t('common:actions.cancel')}
                </button>
              </div>
            ) : (
              <div key={tpl.id} className="shortcut-row">
                <span className="shortcut-row-name">{tpl.name}</span>
                <button className="link-btn" onClick={() => setRenaming({ id: tpl.id, name: tpl.name })}>
                  {t('mailPrefs.templates.rename')}
                </button>
                <button
                  className="link-btn danger"
                  onClick={() => p.set({ mailTemplates: p.mailTemplates.filter((x) => x.id !== tpl.id) })}
                >
                  {t('common:actions.remove')}
                </button>
              </div>
            )
          )}
        </div>
      ) : (
        <p className="imap-note">{t('mailPrefs.templates.none')}</p>
      )}
      <More label={t('mailPrefs.receipts.more')}>
        <Row title={t('mailPrefs.receipts.ask.title')} sub={t('mailPrefs.receipts.ask.sub')}>
          <Toggle on={p.mailReceiptDefault} onChange={(v) => p.set({ mailReceiptDefault: v })} />
        </Row>
        <Row title={t('mailPrefs.receipts.whenAsked.title')} sub={t('mailPrefs.receipts.whenAsked.sub')}>
          <select
            className="setting-select"
            value={p.mailReceipts}
            onChange={(e) => p.set({ mailReceipts: e.target.value as 'ask' | 'never' })}
          >
            <option value="ask">{t('mailPrefs.receipts.whenAsked.askMe')}</option>
            <option value="never">{t('mailPrefs.receipts.whenAsked.never')}</option>
          </select>
        </Row>
      </More>
    </>
  )
}

/** Large files: sent as links to Nextcloud above a size; how long and whether with a password under More */
export function MailLargeFiles() {
  const { t } = useTranslation(['settings', 'common'])
  const p = usePrefs()
  return (
    <>
      <Row title={t('mailPrefs.largeFiles.title')} sub={t('mailPrefs.largeFiles.sub')}>
        <select
          className="setting-select"
          value={p.mailLinkLimitMb}
          onChange={(e) => p.set({ mailLinkLimitMb: Number(e.target.value) })}
        >
          {[5, 10, 15, 20, 25].map((mb) => (
            <option key={mb} value={mb}>
              {t('mailPrefs.largeFiles.size', { size: mb })}
            </option>
          ))}
        </select>
      </Row>
      <More label={t('mailPrefs.largeFiles.more')}>
        <Row title={t('mailPrefs.largeFiles.days.title')} sub={t('mailPrefs.largeFiles.days.sub')}>
          <select
            className="setting-select"
            value={p.mailLinkDays}
            onChange={(e) => p.set({ mailLinkDays: Number(e.target.value) })}
          >
            {[7, 14, 30, 90].map((d) => (
              <option key={d} value={d}>
                {t('mailPrefs.largeFiles.days.count', { count: d })}
              </option>
            ))}
            <option value={0}>{t('mailPrefs.largeFiles.days.noEnd')}</option>
          </select>
        </Row>
        <Row title={t('mailPrefs.largeFiles.password.title')} sub={t('mailPrefs.largeFiles.password.sub')}>
          <Toggle on={p.mailLinkPassword} onChange={(v) => p.set({ mailLinkPassword: v })} />
        </Row>
      </More>
    </>
  )
}

/** What happens to an invitation's mail once it's answered from the mail */
export function InvitationTrashRow() {
  const { t } = useTranslation(['settings', 'common'])
  const value = usePrefs((s) => s.mailInviteTrash)
  return (
    <Row title={t('mailPrefs.inviteTrash.title')} sub={t('mailPrefs.inviteTrash.sub')}>
      <select
        className="setting-select"
        value={value}
        onChange={(e) => usePrefs.getState().set({ mailInviteTrash: e.target.value as InviteTrash })}
      >
        <option value="off">{t('mailPrefs.inviteTrash.keep')}</option>
        <option value="accepted">{t('mailPrefs.inviteTrash.accepted')}</option>
        <option value="answered">{t('mailPrefs.inviteTrash.answered')}</option>
      </select>
    </Row>
  )
}

const blank = (): MailIdentity => ({ id: crypto.randomUUID().slice(0, 8), name: '', email: '' })

/**
 * The addresses a mail server account sends from: its own (from the settings above) and more that the
 * server lets you use, each with a name, a signature and maybe a Reply-To
 */
export function MailIdentities({
  accountId,
  email,
  name
}: {
  accountId: string
  email: string
  name: string
}) {
  const { t } = useTranslation(['settings', 'common'])
  const stored = usePrefs((s) => s.mailIdentities[accountId] ?? NONE)
  const [editing, setEditing] = useState<MailIdentity | null>(null)
  // Nextcloud Mail's addresses: a signature changed here can be saved there too, for the same address
  const [ncAddresses] = useNcSenderAddresses(accountId)
  const [alsoNc, setAlsoNc] = useState(false)
  const [ncStatus, setNcStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const own = stored.find((i) => i.id === 'account')
  const list: MailIdentity[] = [
    { ...own, id: 'account', name, email },
    ...stored.filter((i) => i.id !== 'account')
  ]

  useEffect(() => setEditing(null), [accountId])
  const edit = (i: MailIdentity | null): void => {
    setEditing(i)
    setAlsoNc(false)
    if (i) setNcStatus(null)
  }

  const save = (next: MailIdentity[]): void => {
    const prefs = usePrefs.getState()
    prefs.set({ mailIdentities: { ...prefs.mailIdentities, [accountId]: next } })
    // Mail reads its accounts again, with the new addresses
    if (useMail.getState().accounts[accountId]) forgetMail(accountId)
  }
  const commit = (): void => {
    if (!editing) return
    const ncMatch =
      alsoNc && ncAddresses
        ? matchNcAddress(ncAddresses, editing.id === 'account' ? email : editing.email)
        : undefined
    if (ncMatch)
      void alsoInNextcloud(accountId, ncMatch, editing.signature).then((error) =>
        setNcStatus(
          error
            ? { ok: false, text: t('mailFb.signatures.notToo', { error }) }
            : { ok: true, text: t('mailFb.signatures.savedToo') }
        )
      )
    if (editing.id === 'account') {
      // The account's own address and name come from its settings: only the signature and Reply-To here
      const entry: MailIdentity = {
        id: 'account',
        name: '',
        email: '',
        ...(editing.signature ? { signature: editing.signature } : {}),
        ...(editing.replyTo ? { replyTo: editing.replyTo } : {})
      }
      save([entry, ...stored.filter((i) => i.id !== 'account')])
    } else {
      const known = stored.some((i) => i.id === editing.id)
      save(known ? stored.map((i) => (i.id === editing.id ? editing : i)) : [...stored, editing])
    }
    edit(null)
  }
  const valid = editing && (editing.id === 'account' || (isEmail(editing.email) && !!editing.name.trim()))
  /** "Name <address>", or the address, and whether it has a signature */
  const describe = (i: MailIdentity): string => {
    const who = i.name ? `${i.name} <${i.email || '…'}>` : i.email || t('mailPrefs.identities.yourAddress')
    return i.signature ? t('mailPrefs.identities.withSignature', { who }) : who
  }

  return (
    <div className="mail-identities">
      <div className="sr-title">{t('mailPrefs.identities.title')}</div>
      <div className="sr-sub">{t('mailPrefs.identities.sub')}</div>
      {list.map((i) =>
        editing?.id === i.id ? null : (
          <div key={i.id} className="shortcut-row">
            <span className="shortcut-row-name">{describe(i)}</span>
            <button className="link-btn" onClick={() => edit({ ...i })}>
              <Pencil size={12} /> {t('common:actions.change')}
            </button>
            {i.id !== 'account' && (
              <button className="link-btn danger" onClick={() => save(stored.filter((x) => x.id !== i.id))}>
                <Trash2 size={12} /> {t('common:actions.remove')}
              </button>
            )}
          </div>
        )
      )}
      {editing && (
        <div className="mail-identity-form">
          {editing.id !== 'account' && (
            <div className="imap-grid">
              <label className="imap-wide">
                <span>{t('mailPrefs.identities.name')}</span>
                <input
                  className="input"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </label>
              <label className="imap-wide">
                <span>{t('mailPrefs.identities.email')}</span>
                <input
                  className="input"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value.trim() })}
                />
              </label>
            </div>
          )}
          <label className="mail-identity-field">
            <span>{t('mailPrefs.identities.replyTo')}</span>
            <input
              className="input"
              placeholder={t('mailPrefs.identities.replyToPlaceholder')}
              value={editing.replyTo ?? ''}
              onChange={(e) => setEditing({ ...editing, replyTo: e.target.value.trim() || undefined })}
            />
          </label>
          <label className="mail-identity-field">
            <span>{t('mailPrefs.identities.signature')}</span>
            <textarea
              className="input mail-signature-input"
              rows={4}
              value={editing.signature ?? ''}
              onChange={(e) => setEditing({ ...editing, signature: e.target.value || undefined })}
            />
          </label>
          <AlsoInNextcloud
            list={ncAddresses}
            email={editing.id === 'account' ? email : editing.email}
            on={alsoNc}
            onChange={setAlsoNc}
          />
          <div className="imap-actions">
            <button className="btn btn-tertiary small" onClick={() => edit(null)}>
              <X size={13} /> {t('common:actions.cancel')}
            </button>
            <button className="btn btn-primary small" disabled={!valid} onClick={commit}>
              {t('common:actions.save')}
            </button>
          </div>
        </div>
      )}
      {ncStatus && <p className={`imap-status${ncStatus.ok ? ' ok' : ' error'}`}>{ncStatus.text}</p>}
      {!editing && (
        <button className="btn btn-tertiary small" onClick={() => edit(blank())}>
          <Plus size={13} /> {t('mailPrefs.identities.add')}
        </button>
      )}
    </div>
  )
}
