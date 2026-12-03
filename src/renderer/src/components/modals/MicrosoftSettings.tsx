import { useEffect, useState } from 'react'
import { LogIn, Trash2 } from 'lucide-react'
import type { MsAccountInfo, MsMode, MsPart } from '@shared/microsoft'
import { useApp } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { msErrorText, setAccounts } from '@renderer/sync/microsoft'
import { Toggle } from '../common/Modal'

// Settings → Microsoft 365: Outlook.com and Microsoft 365 accounts, signed in in the browser. Each shows
// as its own hub in the left bar, or in one of your servers' Mail, Calendar and Contacts. Signing in needs
// an app registration in Microsoft Entra (its Application ID), which this page explains.

const PARTS: { id: MsPart; label: string }[] = [
  { id: 'mail', label: 'Mail' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'contacts', label: 'Contacts' }
]

const MODES: { id: MsMode; label: string; sub: string }[] = [
  {
    id: 'hub',
    label: 'As its own hub',
    sub: 'An entry of its own in the left bar, like a server, with its Mail, Calendar and Contacts.'
  },
  {
    id: 'integrated',
    label: 'In my server’s parts',
    sub: 'Its mail as another account in Mail, its calendars in Calendar, and “Microsoft contacts” in Contacts.'
  }
]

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

function ServerSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <select className="setting-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {order.map((id) => (
        <option key={id} value={id}>
          {accounts[id]?.info.label ?? id}
        </option>
      ))}
    </select>
  )
}

export function MicrosoftSettings() {
  const accounts = useMicrosoft((s) => s.accounts)
  const servers = useApp((s) => s.accountOrder)
  const [builtIn, setBuiltIn] = useState('')
  const [clientId, setClientId] = useState('')
  const [tenant, setTenant] = useState('common')
  const [mode, setMode] = useState<MsMode>('hub')
  const [serverId, setServerId] = useState('')
  const [parts, setParts] = useState<Record<MsPart, boolean>>({ mail: true, calendar: true, contacts: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.hubbub.microsoft.builtInClientId().then(setBuiltIn)
  }, [])
  // The app registration used before, for the next account
  useEffect(() => {
    if (!clientId && accounts[0]) {
      setClientId(accounts[0].clientId)
      setTenant(accounts[0].tenant)
    }
  }, [accounts, clientId])
  const server = serverId || servers[0] || ''

  const signIn = async (replaces?: MsAccountInfo): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await window.hubbub.microsoft.signIn(
        replaces
          ? {
              clientId: replaces.clientId,
              tenant: replaces.tenant,
              mode: replaces.mode,
              serverId: replaces.serverId,
              parts: replaces.parts,
              replaces: replaces.id
            }
          : { clientId: clientId || builtIn, tenant, mode, serverId: server, parts }
      )
      if (!r.ok) {
        if (r.error !== 'cancelled') setError(r.error)
      } else setAccounts(await window.hubbub.microsoft.list())
    } catch (err) {
      setError(msErrorText(err))
    } finally {
      setBusy(false)
    }
  }
  const update = async (
    id: string,
    patch: Parameters<typeof window.hubbub.microsoft.update>[1]
  ): Promise<void> => setAccounts(await window.hubbub.microsoft.update(id, patch))

  return (
    <div className="ms-settings">
      <h3 className="settings-subhead">Microsoft 365 and Outlook.com</h3>
      <p className="ms-intro">
        Read and write your Microsoft mail, calendars and contacts in Hubbub. You sign in with Microsoft in
        your browser; Hubbub keeps the sign-in encrypted on this computer and talks to Microsoft directly, not
        through your Nextcloud.
      </p>

      {accounts.map((a) => (
        <div key={a.id} className="ms-account">
          <div className="ms-account-head">
            <span className="ms-account-dot" style={{ background: a.color }} />
            <div className="ms-account-name">
              <div className="sr-title">{a.name}</div>
              <div className="sr-sub">{a.email}</div>
            </div>
            {(a.needsSignIn || a.missingScopes) && (
              <button className="btn btn-primary" disabled={busy} onClick={() => void signIn(a)}>
                <LogIn size={15} /> Sign in again
              </button>
            )}
            <button
              className="icon-btn"
              title="Remove this account from Hubbub"
              onClick={() => void window.hubbub.microsoft.remove(a.id).then(setAccounts)}
            >
              <Trash2 size={16} />
            </button>
          </div>
          {a.needsSignIn && <p className="ms-note error">Signed out: sign in again to see this account.</p>}
          {a.missingScopes && !a.needsSignIn && (
            <p className="ms-note">Sign in again to allow the parts you turned on.</p>
          )}
          <Row title="Show it">
            <select
              className="setting-select"
              value={a.mode}
              onChange={(e) => void update(a.id, { mode: e.target.value as MsMode })}
            >
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </Row>
          <Row
            title={a.mode === 'hub' ? 'Kept with' : 'In the parts of'}
            sub={a.mode === 'hub' ? 'Where what’s read is kept, to work offline' : undefined}
          >
            <ServerSelect value={a.serverId} onChange={(id) => void update(a.id, { serverId: id })} />
          </Row>
          {PARTS.map((p) => (
            <Row key={p.id} title={p.label}>
              <Toggle
                on={a.parts[p.id]}
                onChange={(v) => void update(a.id, { parts: { ...a.parts, [p.id]: v } })}
              />
            </Row>
          ))}
        </div>
      ))}

      <h3 className="settings-subhead">Add an account</h3>
      <Row
        title="Application (client) ID"
        sub={
          builtIn
            ? 'Leave empty to use Hubbub’s own.'
            : 'From your app registration in Microsoft Entra (see below).'
        }
      >
        <input
          className="input ms-input"
          placeholder={builtIn || '00000000-0000-0000-0000-000000000000'}
          value={clientId}
          spellCheck={false}
          onChange={(e) => setClientId(e.target.value.trim())}
        />
      </Row>
      <Row
        title="Tenant"
        sub="“common” for work, school and personal accounts; or your organization’s ID or domain."
      >
        <input
          className="input ms-input"
          value={tenant}
          spellCheck={false}
          onChange={(e) => setTenant(e.target.value.trim())}
        />
      </Row>
      <Row title="Show it">
        <select className="setting-select" value={mode} onChange={(e) => setMode(e.target.value as MsMode)}>
          {MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </Row>
      <p className="ms-note">{MODES.find((m) => m.id === mode)?.sub}</p>
      <Row title={mode === 'hub' ? 'Kept with' : 'In the parts of'}>
        <ServerSelect value={server} onChange={setServerId} />
      </Row>
      <div className="ms-parts">
        {PARTS.map((p) => (
          <label key={p.id} className="ms-part">
            <input
              type="checkbox"
              checked={parts[p.id]}
              onChange={(e) => setParts({ ...parts, [p.id]: e.target.checked })}
            />{' '}
            {p.label}
          </label>
        ))}
      </div>
      <div className="ms-actions">
        <button
          className="btn btn-primary"
          disabled={busy || !server || !(clientId || builtIn) || !Object.values(parts).some(Boolean)}
          onClick={() => void signIn()}
        >
          <LogIn size={15} /> {busy ? 'Waiting for you to sign in in the browser…' : 'Sign in with Microsoft'}
        </button>
        {busy && (
          <button className="btn btn-tertiary" onClick={() => void window.hubbub.microsoft.cancelSignIn()}>
            Cancel
          </button>
        )}
      </div>
      {error && <p className="ms-note error">{error}</p>}

      <details className="ms-help">
        <summary>How to get an Application (client) ID</summary>
        <ol>
          <li>
            Sign in to the Microsoft Entra admin center (entra.microsoft.com) and open Applications → App
            registrations → New registration.
          </li>
          <li>
            Name it (for example “Hubbub”). Under Supported account types choose who may use it: your
            organization only, or any organization and personal Microsoft accounts.
          </li>
          <li>
            Under Redirect URI choose “Public client/native (mobile &amp; desktop)” and enter{' '}
            <code>http://localhost</code>. Register.
          </li>
          <li>
            Under Authentication, set “Allow public client flows” to Yes. No client secret is needed: Hubbub
            signs in with PKCE.
          </li>
          <li>
            Under API permissions add Microsoft Graph delegated permissions: offline_access, User.Read,
            Mail.ReadWrite, Mail.Send, Calendars.ReadWrite and Contacts.ReadWrite (only those of the parts you
            use). An admin may need to grant consent for the organization.
          </li>
          <li>Copy the Application (client) ID from Overview into the field above.</li>
        </ol>
        <p>
          The tenant is “common” for an app open to all accounts, “organizations” for work and school accounts
          only, “consumers” for Outlook.com only, or your directory’s ID for one organization.
        </p>
      </details>
    </div>
  )
}
