import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Filter, Pencil, Plus, Trash2 } from 'lucide-react'
import { describeRule, missingExtensions, newRuleId, type MailRule } from '@renderer/lib/sieve-rules'
import { hasOwnRules } from '@renderer/lib/sieve'
import { useMailRules } from '@renderer/store/mail-rules'
import { usePrefs } from '@renderer/store/prefs'
import { loadMailRules, rulesVia, saveMailRules, setRulesVia } from '@renderer/sync/mail-rules'
import { RuleEditor } from '../mail/RuleEditor'
import { Toggle } from '../common/Modal'

// Settings → Mail: the mail rules (Sieve) of a server's mail: each as a sentence, on or off, in the
// order they run; new ones and changes in the rule editor; Nextcloud Mail's filters taken over as rules;
// the script's other rules shown, and changeable as text.

export function MailFilters({ accountId, source }: { accountId: string; source: 'nextcloud' | 'imap' }) {
  const state = useMailRules((s) => s.accounts[accountId])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MailRule | null>(null)
  // Asked in the row (a dialog would close Settings)
  const [asking, setAsking] = useState<string | null>(null)

  useEffect(() => {
    if (open) void loadMailRules(accountId)
  }, [accountId, source, open])

  const via = usePrefs((s) => s.mailRulesVia[accountId] ?? rulesVia(accountId))
  const rules = state?.rules ?? []
  const busy = !!state?.saving
  const save = (next: MailRule[], message?: string): Promise<boolean> =>
    saveMailRules(accountId, next, { message })
  const move = (i: number, by: -1 | 1): void => {
    const next = [...rules]
    ;[next[i + by], next[i]] = [next[i], next[i + by]]
    void save(next)
  }

  return (
    <div className="mail-filters">
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">Mail rules</div>
          <div className="sr-sub">
            Sort mail on the mail server as it arrives (Sieve): move, copy, mark, star or tag it, forward it,
            reply automatically, or delete it, by who sent it, who it’s to, the subject, a mailing list, any
            header, its text or size.
          </div>
        </div>
        <button className="btn btn-tertiary" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show rules'}
        </button>
      </div>
      {open && (
        <div className="mf-body">
          <label className="mf-line">
            <span>Kept through</span>
            <select
              className="setting-select"
              value={via}
              onChange={(e) => {
                setRulesVia(accountId, e.target.value as 'auto' | 'nextcloud' | 'imap')
                void loadMailRules(accountId)
              }}
            >
              <option value="auto">Nextcloud Mail if it has a filter server, else the mail server</option>
              <option value="nextcloud">Nextcloud Mail (its Sieve script editor)</option>
              <option value="imap">The mail server directly (ManageSieve)</option>
            </select>
          </label>
          {state?.status === 'loading' && <p className="imap-note">Reading the rules…</p>}
          {state?.status === 'error' && (
            <div className="imap-note error">
              {state.error}
              {source === 'imap' && (
                <SieveServer accountId={accountId} onChange={() => void loadMailRules(accountId)} />
              )}
            </div>
          )}
          {state?.status === 'ready' && (
            <>
              {state.where && <p className="imap-note">Read from {state.where}</p>}
              {state.fromScript > 0 && (
                <div className="mf-takeover">
                  <span>
                    {state.fromScript} {state.fromScript === 1 ? 'rule was' : 'rules were'} read from the
                    Sieve script as it was written (by hand, in Nextcloud Mail or another app).{' '}
                    {state.fromScript === 1 ? 'It becomes a Hubbub rule' : 'They become Hubbub rules'} when
                    the rules are saved; what Hubbub can’t show stays as text below, and runs first.
                  </span>
                  <button
                    className="btn btn-tertiary"
                    disabled={busy}
                    onClick={() => void saveMailRules(accountId, rules, { message: 'Saved as Hubbub rules' })}
                  >
                    Save now
                  </button>
                </div>
              )}
              {rules.length === 0 && !editing && <p className="imap-note">No rules yet.</p>}
              {rules.map((r, i) =>
                editing?.id === r.id ? (
                  <RuleEditor
                    key={r.id}
                    rule={r}
                    folders={state.folders}
                    extensions={state.extensions}
                    busy={busy}
                    onCancel={() => setEditing(null)}
                    onSave={async (rule) => {
                      if (
                        await save(
                          rules.map((x) => (x.id === rule.id ? rule : x)),
                          'Rule saved'
                        )
                      )
                        setEditing(null)
                    }}
                  />
                ) : (
                  <div key={r.id} className={`mf-filter${r.enabled ? '' : ' off'}`}>
                    <Filter size={16} className="mf-icon" />
                    <div className="mf-text">
                      <div className="mf-name">{r.name}</div>
                      <div className="mf-what">{describeRule(r)}</div>
                      {missingExtensions(r, state.extensions).length > 0 && (
                        <div className="mf-what error">
                          The mail server doesn’t support {missingExtensions(r, state.extensions).join(', ')}
                        </div>
                      )}
                    </div>
                    <button
                      className="icon-btn small"
                      title="Earlier"
                      disabled={busy || i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      className="icon-btn small"
                      title="Later"
                      disabled={busy || i === rules.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button className="icon-btn small" title="Edit" onClick={() => setEditing(r)}>
                      <Pencil size={15} />
                    </button>
                    {asking === r.id ? (
                      <span className="mf-ask">
                        Delete?
                        <button
                          className="link-btn danger"
                          disabled={busy}
                          onClick={() => {
                            setAsking(null)
                            void save(
                              rules.filter((x) => x.id !== r.id),
                              'Rule deleted'
                            )
                          }}
                        >
                          Yes
                        </button>
                        <button className="link-btn" onClick={() => setAsking(null)}>
                          No
                        </button>
                      </span>
                    ) : (
                      <button
                        className="icon-btn small"
                        title="Delete"
                        disabled={busy}
                        onClick={() => setAsking(r.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    <Toggle
                      on={r.enabled}
                      disabled={busy}
                      onChange={(v) =>
                        void save(rules.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)))
                      }
                    />
                  </div>
                )
              )}
              {editing && !rules.some((r) => r.id === editing.id) ? (
                <RuleEditor
                  rule={editing}
                  folders={state.folders}
                  extensions={state.extensions}
                  busy={busy}
                  onCancel={() => setEditing(null)}
                  onSave={async (rule) => {
                    if (await save([...rules, rule], 'Rule added')) setEditing(null)
                  }}
                />
              ) : (
                <button
                  className="link-btn mf-new"
                  onClick={() =>
                    setEditing({
                      id: newRuleId(),
                      name: '',
                      enabled: true,
                      match: 'all',
                      conditions: [{ field: 'from', op: 'contains', values: [] }],
                      actions: [{ type: 'move', folder: '', create: true }],
                      stop: false
                    })
                  }
                >
                  <Plus size={14} /> New rule
                </button>
              )}
              <OwnRules
                rest={state.rest}
                onSave={(text) => saveMailRules(accountId, rules, { rest: text, message: 'Saved' })}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** The filter server, when it isn't the mail server's own at port 4190 (or what its domain publishes) */
function SieveServer({ accountId, onChange }: { accountId: string; onChange: () => void }) {
  const saved = usePrefs((s) => s.sieveServers[accountId])
  const [host, setHost] = useState(saved?.host ?? '')
  const [port, setPort] = useState(String(saved?.port ?? 4190))
  return (
    <div className="mf-server">
      <span>Filter server (ManageSieve):</span>
      <input
        className="input"
        placeholder="Same as the mail server"
        value={host}
        onChange={(e) => setHost(e.target.value)}
      />
      <input
        className="input mf-port"
        value={port}
        onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
      />
      <button
        className="btn btn-tertiary"
        onClick={() => {
          const prefs = usePrefs.getState()
          prefs.set({
            sieveServers: {
              ...prefs.sieveServers,
              [accountId]: { host: host.trim() || undefined, port: Number(port) || 4190 }
            }
          })
          onChange()
        }}
      >
        Try again
      </button>
    </div>
  )
}

/** The rest of the script (not Hubbub's rules), and changing it as text */
function OwnRules({ rest, onSave }: { rest: string; onSave: (text: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const text = rest.replace(/\r\n/g, '\n').trim()
  if (editing === null)
    return (
      <div className="mf-own">
        <div className="mf-own-head">
          <span>
            {hasOwnRules(rest)
              ? 'The rest of the Sieve script (it runs before the rules above)'
              : 'The rest of the Sieve script'}
          </span>
          <button className="link-btn" onClick={() => setEditing(text)}>
            {text ? 'Edit' : 'Write some'}
          </button>
        </div>
        {text ? (
          <pre className="mf-script">{text}</pre>
        ) : (
          <p className="imap-note">Nothing else: only the rules above.</p>
        )}
      </div>
    )
  return (
    <div className="mf-own">
      <div className="mf-own-head">
        <span>The rest of the Sieve script</span>
      </div>
      <textarea
        className="input mf-script-edit"
        rows={10}
        spellCheck={false}
        value={editing}
        onChange={(e) => setEditing(e.target.value)}
      />
      <div className="mf-buttons">
        <span className="mf-problem">The mail server checks it before saving.</span>
        <button className="btn btn-tertiary" onClick={() => setEditing(null)}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const ok = await onSave(editing.replace(/\r?\n/g, '\r\n'))
            setBusy(false)
            if (ok) setEditing(null)
          }}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}
