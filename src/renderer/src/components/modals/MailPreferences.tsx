import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import type { MailIdentity } from '@shared/mail'
import type { InviteTrash } from '@renderer/lib/invitations'
import { isEmail } from '@renderer/lib/mail-compose'
import { usePrefs } from '@renderer/store/prefs'
import { useMail } from '@renderer/store/mail'
import { forgetMail } from '@renderer/sync/mail'
import { Toggle } from '../common/Modal'

// Settings → Mail, for Mail itself: how messages are read and written (for all servers), the pictures
// loaded for senders you trust, your templates, and per mail server account the addresses you send from
// with their signatures. Everything is changed here in place: a dialog would close Settings.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

export function MailPreferences() {
  const p = usePrefs()
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  return (
    <div className="mail-prefs">
      <h3 className="settings-subhead">Reading and writing</h3>
      <Row title="Mark messages read when opened" sub="Off: they stay unread until you mark them (U).">
        <Toggle
          on={p.mailMarkRead === 'open'}
          onChange={(v) => p.set({ mailMarkRead: v ? 'open' : 'manual' })}
        />
      </Row>
      <Row title="Group messages into conversations" sub="Replies are shown with the messages they answer.">
        <Toggle on={p.mailConversations} onChange={(v) => p.set({ mailConversations: v })} />
      </Row>
      <Row title="Notify me of new mail" sub="A desktop notification for new messages in your inbox.">
        <Toggle on={p.mailNotify} onChange={(v) => p.set({ mailNotify: v })} />
      </Row>
      <Row title="Write in plain text" sub="New messages start without formatting.">
        <Toggle on={p.mailPlainText} onChange={(v) => p.set({ mailPlainText: v })} />
      </Row>
      <Row
        title="Large files as links"
        sub="Files larger than this are offered as a link instead (uploaded to Mail attachments in your files). A mail server that takes less makes it smaller."
      >
        <select
          className="setting-select"
          value={p.mailLinkLimitMb}
          onChange={(e) => p.set({ mailLinkLimitMb: Number(e.target.value) })}
        >
          <option value={5}>5 MB</option>
          <option value={10}>10 MB</option>
          <option value={15}>15 MB</option>
          <option value={20}>20 MB</option>
          <option value={25}>25 MB</option>
        </select>
      </Row>
      <Row
        title="Links to large files work for"
        sub="Then the link stops working; the file stays in your files."
      >
        <select
          className="setting-select"
          value={p.mailLinkDays}
          onChange={(e) => p.set({ mailLinkDays: Number(e.target.value) })}
        >
          <option value={7}>7 days</option>
          <option value={14}>14 days</option>
          <option value={30}>30 days</option>
          <option value={90}>90 days</option>
          <option value={0}>No end</option>
        </select>
      </Row>
      <Row
        title="Protect links to large files with a password"
        sub="Each link gets its own password, which you tell the recipients another way (it isn’t put in the mail)."
      >
        <Toggle on={p.mailLinkPassword} onChange={(v) => p.set({ mailLinkPassword: v })} />
      </Row>
      <Row
        title="Time to take back a sent message"
        sub="Sending waits this long, with Undo, before the message goes."
      >
        <select
          className="setting-select"
          value={p.mailUndoSend}
          onChange={(e) => p.set({ mailUndoSend: Number(e.target.value) })}
        >
          <option value={0}>None</option>
          <option value={5}>5 seconds</option>
          <option value={10}>10 seconds</option>
          <option value={20}>20 seconds</option>
          <option value={30}>30 seconds</option>
        </select>
      </Row>
      <Row
        title="Ask for read receipts"
        sub="New messages ask the recipients’ mail apps to confirm when they’re opened. Many never do."
      >
        <Toggle on={p.mailReceiptDefault} onChange={(v) => p.set({ mailReceiptDefault: v })} />
      </Row>
      <Row title="When a message asks for a read receipt" sub="Nothing is ever sent without asking you.">
        <select
          className="setting-select"
          value={p.mailReceipts}
          onChange={(e) => p.set({ mailReceipts: e.target.value as 'ask' | 'never' })}
        >
          <option value="ask">Ask me</option>
          <option value="never">Never send one</option>
        </select>
      </Row>
      <Row
        title="After answering an invitation in a mail"
        sub="Yes, Maybe or No on the invitation in the mail. The mail goes to Trash (with Undo), not away for good."
      >
        <select
          className="setting-select"
          value={p.mailInviteTrash}
          onChange={(e) => p.set({ mailInviteTrash: e.target.value as InviteTrash })}
        >
          <option value="off">Keep the mail</option>
          <option value="accepted">Move it to Trash after accepting</option>
          <option value="answered">Move it to Trash after any answer</option>
        </select>
      </Row>
      <Row
        title="Pictures from the internet"
        sub="Pictures in mail are loaded only when you ask, or always for these senders and domains (never for junk)."
      >
        <span />
      </Row>
      {p.mailTrustedImages.length ? (
        <div className="mail-prefs-list">
          {p.mailTrustedImages.map((t) => (
            <div key={t} className="shortcut-row">
              <span className="shortcut-row-name">{t.startsWith('@') ? `Everyone at ${t.slice(1)}` : t}</span>
              <button
                className="link-btn danger"
                onClick={() => p.set({ mailTrustedImages: p.mailTrustedImages.filter((x) => x !== t) })}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="imap-note">No senders yet: choose “Always from …” under a message.</p>
      )}
      <Row
        title="Templates"
        sub="Messages you send often: insert one while writing (Templates), or save the message you write as one."
      >
        <span />
      </Row>
      {p.mailTemplates.length ? (
        <div className="mail-prefs-list">
          {p.mailTemplates.map((t) =>
            renaming?.id === t.id ? (
              <div key={t.id} className="shortcut-row">
                <input
                  className="input"
                  autoFocus
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: t.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renaming.name.trim()) {
                      p.set({
                        mailTemplates: p.mailTemplates.map((x) =>
                          x.id === t.id ? { ...x, name: renaming.name.trim() } : x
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
                  Cancel
                </button>
              </div>
            ) : (
              <div key={t.id} className="shortcut-row">
                <span className="shortcut-row-name">{t.name}</span>
                <button className="link-btn" onClick={() => setRenaming({ id: t.id, name: t.name })}>
                  Rename
                </button>
                <button
                  className="link-btn danger"
                  onClick={() => p.set({ mailTemplates: p.mailTemplates.filter((x) => x.id !== t.id) })}
                >
                  Remove
                </button>
              </div>
            )
          )}
        </div>
      ) : (
        <p className="imap-note">No templates yet.</p>
      )}
    </div>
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
  const stored = usePrefs((s) => s.mailIdentities[accountId] ?? NONE)
  const [editing, setEditing] = useState<MailIdentity | null>(null)
  const own = stored.find((i) => i.id === 'account')
  const list: MailIdentity[] = [
    { ...own, id: 'account', name, email },
    ...stored.filter((i) => i.id !== 'account')
  ]

  useEffect(() => setEditing(null), [accountId])

  const save = (next: MailIdentity[]): void => {
    const prefs = usePrefs.getState()
    prefs.set({ mailIdentities: { ...prefs.mailIdentities, [accountId]: next } })
    // Mail reads its accounts again, with the new addresses
    if (useMail.getState().accounts[accountId]) forgetMail(accountId)
  }
  const commit = (): void => {
    if (!editing) return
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
    setEditing(null)
  }
  const valid = editing && (editing.id === 'account' || (isEmail(editing.email) && !!editing.name.trim()))

  return (
    <div className="mail-identities">
      <div className="sr-title">Sender addresses and signatures</div>
      <div className="sr-sub">
        The addresses you can send from with this mail server (the server must allow them), each with its own
        signature.
      </div>
      {list.map((i) =>
        editing?.id === i.id ? null : (
          <div key={i.id} className="shortcut-row">
            <span className="shortcut-row-name">
              {i.name ? `${i.name} <${i.email || '…'}>` : i.email || 'Your address (set above)'}
              {i.signature ? ' · signature' : ''}
            </span>
            <button className="link-btn" onClick={() => setEditing({ ...i })}>
              <Pencil size={12} /> Change
            </button>
            {i.id !== 'account' && (
              <button className="link-btn danger" onClick={() => save(stored.filter((x) => x.id !== i.id))}>
                <Trash2 size={12} /> Remove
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
                <span>Name</span>
                <input
                  className="input"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </label>
              <label className="imap-wide">
                <span>Email address</span>
                <input
                  className="input"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value.trim() })}
                />
              </label>
            </div>
          )}
          <label className="mail-identity-field">
            <span>Replies go to (optional)</span>
            <input
              className="input"
              placeholder="Leave empty for this address"
              value={editing.replyTo ?? ''}
              onChange={(e) => setEditing({ ...editing, replyTo: e.target.value.trim() || undefined })}
            />
          </label>
          <label className="mail-identity-field">
            <span>Signature (text, or HTML pasted from a signature generator)</span>
            <textarea
              className="input mail-signature-input"
              rows={4}
              value={editing.signature ?? ''}
              onChange={(e) => setEditing({ ...editing, signature: e.target.value || undefined })}
            />
          </label>
          <div className="imap-actions">
            <button className="btn btn-tertiary small" onClick={() => setEditing(null)}>
              <X size={13} /> Cancel
            </button>
            <button className="btn btn-primary small" disabled={!valid} onClick={commit}>
              Save
            </button>
          </div>
        </div>
      )}
      {!editing && (
        <button className="btn btn-tertiary small" onClick={() => setEditing(blank())}>
          <Plus size={13} /> Add an address
        </button>
      )}
    </div>
  )
}
