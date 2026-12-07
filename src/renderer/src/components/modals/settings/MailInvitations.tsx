import { useEffect, useState } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import { MAX_INVITATION_FOLDERS, type ImapConfig } from '@shared/ipc'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import {
  chosenMailboxes,
  forgetHandledMail,
  holdsMessages,
  mailInvitationState,
  scanMail,
  setChosenMailboxes,
  setMailInvitations,
  type MailInvitationState
} from '@renderer/sync/mail-invitations'
import { clearMailDebug, mailDebugText, useMailDebug } from '@renderer/sync/mail-debug'
import { copyText } from '@renderer/sync/actions'
import { talk, type MailAccount, type MailMailbox } from '@renderer/api/talk'
import { Toggle } from '../../common/Modal'
import { GoTo, Row } from './ui'
import { dateLocale } from '@renderer/lib/locale'

// Settings → Mail → Invitations: per server, whether meeting invitations in the mail are added to the
// calendar, and which folders are looked through. They're read from the server's mail account as set up in
// Accounts (Nextcloud Mail, or the mail server over IMAP), never from a second set of server settings; and
// nothing is sent from here: answers go through the calendar, and Nextcloud mails them to the organizer.

export function MailInvitations() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const enabled = usePrefs((s) => s.mailInvitations)
  const sources = usePrefs((s) => s.mailInvitationSource)
  const checks = usePrefs((s) => s.mailInvitationCheck)
  const [states, setStates] = useState<Record<string, MailInvitationState>>({})
  useEffect(() => {
    let alive = true
    for (const id of order) {
      void mailInvitationState(id).then((st) => alive && setStates((s) => ({ ...s, [id]: st })))
    }
    return () => {
      alive = false
    }
  }, [order])
  return (
    <>
      {order.map((id) => {
        const st = states[id]
        const source = sources[id] ?? 'nextcloud'
        const on = !!enabled[id]
        const unavailable = source === 'nextcloud' && st?.available === false
        return (
          <div key={id} className="mail-invitations">
            <Row
              title={`Invitations from mail${order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''}`}
              sub="Meeting invitations in your inbox, and in other folders you choose (from Microsoft Teams, Outlook, Google and others), are added to your default calendar, so you can see and answer them. The mails stay unread. Checked every few minutes while Hubbub runs."
            >
              <Toggle on={on} disabled={!on && unavailable} onChange={(v) => setMailInvitations(id, v)} />
            </Row>
            <p className="imap-note">
              Read from {source === 'nextcloud' ? 'Nextcloud Mail' : <ImapName accountId={id} />}, the mail
              account in{' '}
              <GoTo page="accounts" section="mail-accounts">
                Accounts
              </GoTo>
              .
            </p>
            {unavailable && <p className="imap-note error">{st?.reason}</p>}
            {on && source === 'nextcloud' && st?.available && <NextcloudMailFolders accountId={id} />}
            {on && source === 'imap' && <ImapFolders accountId={id} />}
            {on && <CheckNow accountId={id} check={checks[id]} />}
          </div>
        )
      })}
    </>
  )
}

/** "your mail server (you@example.com)", or a link to set it up */
function ImapName({ accountId }: { accountId: string }) {
  const [config, setConfig] = useState<ImapConfig | null | undefined>(undefined)
  useEffect(() => {
    void window.hubbub.imap.get(accountId).then(setConfig)
  }, [accountId])
  if (config === undefined) return <>your mail server</>
  if (!config?.hasPassword) return <>your mail server (not set up yet)</>
  return <>your mail server ({config.email || `${config.username} at ${config.host}`})</>
}

const folderLabel = (name: string): string => (name.toUpperCase() === 'INBOX' ? 'Inbox' : name)

/** A folder's full name for reading, "Team / Meetings" for "Team.Meetings" */
const folderPath = (name: string, delimiter?: string | null): string =>
  (delimiter ? name.split(delimiter) : [name]).map(folderLabel).join(' / ')

/** Folders as a tree: the inbox first, each folder before its subfolders, with its own name and depth */
function folderTree(
  names: string[],
  delimiter?: string | null
): { id: string; label: string; depth: number }[] {
  const parts = (name: string): string[] => (delimiter ? name.split(delimiter) : [name])
  const rank = (part: string, i: number): number => (i === 0 && part.toUpperCase() === 'INBOX' ? 0 : 1)
  return [...new Set(names)]
    .map((name) => ({ name, parts: parts(name) }))
    .sort((a, b) => {
      for (let i = 0; i < Math.min(a.parts.length, b.parts.length); i++) {
        const order = rank(a.parts[i], i) - rank(b.parts[i], i) || a.parts[i].localeCompare(b.parts[i])
        if (order) return order
      }
      return a.parts.length - b.parts.length
    })
    .map(({ name, parts }) => ({
      id: name,
      label: folderLabel(parts[parts.length - 1]),
      depth: parts.length - 1
    }))
}

/** Folders to tick; the last one ticked can't be unticked */
function FolderChecklist({
  items,
  chosen,
  onChange
}: {
  items: { id: string; label: string; depth?: number }[]
  chosen: string[]
  onChange: (next: string[]) => void
}) {
  const full = chosen.length >= MAX_INVITATION_FOLDERS
  return (
    <div className="folder-checklist">
      {items.map((f) => {
        const on = chosen.includes(f.id)
        return (
          <label key={f.id} className="folder-check" style={{ paddingLeft: 6 + (f.depth ?? 0) * 18 }}>
            <input
              type="checkbox"
              checked={on}
              disabled={on ? chosen.length === 1 : full}
              onChange={(e) =>
                onChange(
                  items
                    .map((i) => i.id)
                    .filter((id) => (id === f.id ? e.target.checked : chosen.includes(id)))
                )
              }
            />
            {f.label}
          </label>
        )
      })}
    </div>
  )
}

/** Which Nextcloud Mail folders are looked through for invitations: the inbox, unless more are chosen */
function NextcloudMailFolders({ accountId }: { accountId: string }) {
  // Re-render when the choice changes
  usePrefs((s) => s.mailInvitationMailboxes[accountId])
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<{ account: MailAccount; mailboxes: MailMailbox[] }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Loaded at once, for the folders' names in the summary
  useEffect(() => {
    if (mail) return
    let alive = true
    const api = talk(accountId)
    void (async () => {
      try {
        const accounts = await api.mailAccounts()
        const all = await Promise.all(
          accounts.map(async (account) => ({
            account,
            mailboxes: (await api.mailMailboxes(account.id)).mailboxes
          }))
        )
        if (alive) setMail(all)
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      alive = false
    }
  }, [mail, accountId])

  const chosenNames = usePrefs.getState().mailInvitationMailboxes[accountId] ?? {}
  const summary = mail
    ? mail.flatMap(({ account, mailboxes }) => {
        const chosen = chosenMailboxes(accountId, account.id, mailboxes)
        const delimiter = chosen.find((m) => m.delimiter)?.delimiter
        return folderTree(
          chosen.map((m) => m.name),
          delimiter
        ).map((f) => folderPath(f.id, delimiter))
      })
    : Object.values(chosenNames)
        .flat()
        .map((name) => folderPath(name))
  const unique = [...new Set(summary.length ? summary : ['Inbox'])]

  return (
    <div className="mail-folders">
      <div className="mail-folders-summary">
        <span className="imap-note">Looks in {unique.join(', ')}</span>
        <button className="btn-link" onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Choose folders…'}
        </button>
      </div>
      {open &&
        (error ? (
          <p className="imap-note error">{error}</p>
        ) : !mail ? (
          <p className="imap-note">Loading folders…</p>
        ) : (
          mail.map(({ account, mailboxes }) => {
            const usable = mailboxes.filter(holdsMessages)
            return (
              <div key={account.id}>
                {mail.length > 1 && <div className="mail-folders-account">{account.emailAddress}</div>}
                <FolderChecklist
                  items={folderTree(
                    usable.map((m) => m.name),
                    usable.find((m) => m.delimiter)?.delimiter
                  )}
                  chosen={chosenMailboxes(accountId, account.id, mailboxes).map((m) => m.name)}
                  onChange={(next) => setChosenMailboxes(accountId, account.id, next)}
                />
              </div>
            )
          })
        ))}
    </div>
  )
}

/**
 * Which folders of the mail server are looked through: kept with its settings (as they always were), and
 * saved with the password already given for it
 */
function ImapFolders({ accountId }: { accountId: string }) {
  const [config, setConfig] = useState<ImapConfig | null>(null)
  const [found, setFound] = useState<{ names: string[]; delimiter?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.hubbub.imap.get(accountId).then(setConfig)
  }, [accountId])
  if (!config?.hasPassword) return null
  const { hasPassword: _p, hasSmtpPassword: _s, ...settings } = config
  const choose = async (): Promise<void> => {
    setBusy(true)
    setError('')
    const r = await window.hubbub.imap.test(accountId, settings)
    setBusy(false)
    if (r.folders) setFound({ names: r.folders, delimiter: r.delimiter })
    else setError(r.error ?? 'Couldn’t connect')
  }
  const change = async (folders: string[]): Promise<void> => {
    const next = { ...settings, folders }
    try {
      await window.hubbub.imap.set(accountId, next)
      setConfig({ ...config, folders })
      void scanMail(accountId)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <div className="mail-folders">
      <div className="mail-folders-summary">
        <span className="imap-note">
          Looks in {config.folders.map((f) => folderPath(f, found?.delimiter)).join(', ')}
        </span>
        <button className="btn-link" disabled={busy} onClick={() => (found ? setFound(null) : void choose())}>
          {busy ? 'Connecting…' : found ? 'Done' : 'Choose folders…'}
        </button>
      </div>
      {found && (
        <FolderChecklist
          items={folderTree([...config.folders, ...found.names], found.delimiter)}
          chosen={config.folders}
          onChange={(next) => void change(next)}
        />
      )}
      {error && <p className="imap-note error">{error}</p>}
    </div>
  )
}

/** "Check now", and what the last check found */
function CheckNow({
  accountId,
  check
}: {
  accountId: string
  check?: { at: number; error?: string; added?: number; changed?: number }
}) {
  const [busy, setBusy] = useState(false)
  const [debug, setDebug] = useState(false)
  const run = async (): Promise<void> => {
    setBusy(true)
    await scanMail(accountId)
    setBusy(false)
  }
  const time = check
    ? new Date(check.at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : ''
  const found = !check
    ? ''
    : [
        check.added ? `${check.added} new ${check.added === 1 ? 'invitation' : 'invitations'}` : '',
        check.changed ? `${check.changed} updated` : ''
      ]
        .filter(Boolean)
        .join(', ') || 'nothing new'
  return (
    <div className="imap-check">
      <button className="btn btn-tertiary small" disabled={busy} onClick={() => void run()}>
        <RefreshCw size={14} className={busy ? 'spin' : undefined} /> {busy ? 'Checking…' : 'Check now'}
      </button>
      {check && !busy && (
        <span className={`imap-note${check.error ? ' error' : ''}`}>
          {check.error ? `Last check at ${time} failed: ${check.error}` : `Last checked ${time}: ${found}`}
        </span>
      )}
      <button className="btn-link imap-debug-toggle" onClick={() => setDebug(!debug)}>
        {debug ? 'Hide debug' : 'Show debug'}
      </button>
      {debug && <MailDebug accountId={accountId} busy={busy} onRun={() => void run()} />}
    </div>
  )
}

/** The last hour of what the checks did, to find out why an invitation didn't show up */
function MailDebug({ accountId, busy, onRun }: { accountId: string; busy: boolean; onRun: () => void }) {
  const entries = useMailDebug(accountId)
  return (
    <div className="mail-debug">
      <div className="mail-debug-actions">
        <span className="imap-note">What the checks did in the last hour, newest first.</span>
        <button
          className="btn btn-tertiary small"
          disabled={!entries.length}
          onClick={() => void copyText(mailDebugText(entries), 'Debug log copied')}
        >
          <Copy size={14} /> Copy
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={busy}
          title="Forget which mails were handled and check all mail of the last 30 days again. Invitations already in the calendar are recognised and not added twice."
          onClick={() => {
            forgetHandledMail(accountId)
            onRun()
          }}
        >
          <RefreshCw size={14} /> Look at all mail again
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={!entries.length}
          onClick={() => clearMailDebug(accountId)}
        >
          Clear
        </button>
      </div>
      <div className="mail-debug-list">
        {entries.length === 0 ? (
          <div className="imap-note">Nothing yet. Press Check now.</div>
        ) : (
          entries.map((e, i) => (
            <div key={`${e.at}-${i}`} className={`mail-debug-entry${e.level === 'error' ? ' error' : ''}`}>
              <span className="mail-debug-time">{new Date(e.at).toLocaleTimeString(dateLocale())}</span>
              <span>{e.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
