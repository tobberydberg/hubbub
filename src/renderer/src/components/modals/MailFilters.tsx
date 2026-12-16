import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Filter, Pencil, Plus, Trash2 } from 'lucide-react'
import { describeRule, missingExtensions, newRuleId, type MailRule } from '@renderer/lib/sieve-rules'
import { hasOwnRules } from '@renderer/lib/sieve'
import { updateMailRules, useMailRules } from '@renderer/store/mail-rules'
import { usePrefs } from '@renderer/store/prefs'
import { loadMailRules, rulesVia, saveMailRules, setRulesVia } from '@renderer/sync/mail-rules'
import { RuleEditor } from '../mail/RuleEditor'
import { Toggle } from '../common/Modal'

// Settings → Mail → Rules: the mail rules (Sieve) of a server's mail: each as a sentence, on or off, in the
// order they run; new ones and changes in the rule editor; Nextcloud Mail's filters taken over as rules;
// the script's other rules shown, and changeable as text.

export function MailFilters({
  accountId,
  source,
  label
}: {
  accountId: string
  source: 'nextcloud' | 'imap'
  /** The server's name, with more than one */
  label?: string
}) {
  const { t } = useTranslation(['settings', 'common'])
  const state = useMailRules((s) => s.accounts[accountId])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<MailRule | null>(null)
  // Asked in the row (a dialog would close Settings)
  const [asking, setAsking] = useState<string | null>(null)

  useEffect(() => {
    if (open) void loadMailRules(accountId)
  }, [accountId, source, open])

  // A rule asked for from elsewhere (a contact's card): shown, and opened for editing once read. Rules
  // from the script get new ids each time it's read, so it's found by its name then
  const focus = state?.focus
  useEffect(() => {
    if (!focus) return
    if (!open) return setOpen(true)
    // As it is now: opening has just started reading them again
    const now = useMailRules.getState().accounts[accountId]
    if (now?.status !== 'ready') return
    const rule = now.rules.find((r) => r.id === focus.id) ?? now.rules.find((r) => r.name === focus.name)
    updateMailRules(accountId, (r) => {
      r.focus = undefined
    })
    if (!rule) return
    setEditing(rule)
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-rules-account="${CSS.escape(accountId)}"] .rule-editor`)
        ?.scrollIntoView({ block: 'center' })
    )
  }, [accountId, focus, open, state?.status, state?.rules])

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
    <div className="mail-filters" data-rules-account={accountId}>
      <div className="setting-row">
        <div className="sr-label">
          <div className="sr-title">
            {label
              ? t('mail.titleOnServer', { title: t('mailFilters.title'), server: label })
              : t('mailFilters.title')}
          </div>
          <div className="sr-sub">
            {source === 'imap' ? t('mailFilters.onServer') : t('mailFilters.throughNextcloud')}
          </div>
        </div>
        <button className="btn btn-tertiary" onClick={() => setOpen(!open)}>
          {open ? t('common:actions.hide') : t('mailFilters.show')}
        </button>
      </div>
      {open && (
        <div className="mf-body">
          <label className="mf-line">
            <span>{t('mailFilters.keptThrough')}</span>
            <select
              className="setting-select"
              value={via}
              onChange={(e) => {
                setRulesVia(accountId, e.target.value as 'auto' | 'nextcloud' | 'imap')
                void loadMailRules(accountId)
              }}
            >
              <option value="auto">{t('mailFilters.via.auto')}</option>
              <option value="nextcloud">{t('mailFilters.via.nextcloud')}</option>
              <option value="imap">{t('mailFilters.via.imap')}</option>
            </select>
          </label>
          {state?.status === 'loading' && <p className="imap-note">{t('mailFilters.reading')}</p>}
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
              {state.where && (
                <p className="imap-note">{t('mailFilters.readFrom', { where: state.where })}</p>
              )}
              {state.fromScript > 0 && (
                <div className="mf-takeover">
                  <span>{t('mailFilters.fromScript', { count: state.fromScript })}</span>
                  <button
                    className="btn btn-tertiary"
                    disabled={busy}
                    onClick={() =>
                      void saveMailRules(accountId, rules, { message: t('mailFilters.savedAsHubbub') })
                    }
                  >
                    {t('mailFilters.saveNow')}
                  </button>
                </div>
              )}
              {rules.length === 0 && !editing && <p className="imap-note">{t('mailFilters.none')}</p>}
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
                          t('mailFilters.ruleSaved')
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
                          {t('mailFilters.unsupported', {
                            extensions: missingExtensions(r, state.extensions).join(', ')
                          })}
                        </div>
                      )}
                    </div>
                    <button
                      className="icon-btn small"
                      title={t('mailFilters.earlier')}
                      disabled={busy || i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      className="icon-btn small"
                      title={t('mailFilters.later')}
                      disabled={busy || i === rules.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      className="icon-btn small"
                      title={t('common:actions.edit')}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil size={15} />
                    </button>
                    {asking === r.id ? (
                      <span className="mf-ask">
                        {t('mailFilters.deleteAsk')}
                        <button
                          className="link-btn danger"
                          disabled={busy}
                          onClick={() => {
                            setAsking(null)
                            void save(
                              rules.filter((x) => x.id !== r.id),
                              t('mailFilters.ruleDeleted')
                            )
                          }}
                        >
                          {t('common:actions.yes')}
                        </button>
                        <button className="link-btn" onClick={() => setAsking(null)}>
                          {t('common:actions.no')}
                        </button>
                      </span>
                    ) : (
                      <button
                        className="icon-btn small"
                        title={t('common:actions.delete')}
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
                    if (await save([...rules, rule], t('mailFilters.ruleAdded'))) setEditing(null)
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
                  <Plus size={14} /> {t('mailFilters.newRule')}
                </button>
              )}
              <OwnRules
                rest={state.rest}
                onSave={(text) =>
                  saveMailRules(accountId, rules, { rest: text, message: t('mailFilters.saved') })
                }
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
  const { t } = useTranslation(['settings', 'common'])
  const saved = usePrefs((s) => s.sieveServers[accountId])
  const [host, setHost] = useState(saved?.host ?? '')
  const [port, setPort] = useState(String(saved?.port ?? 4190))
  return (
    <div className="mf-server">
      <span>{t('mailFilters.server.label')}</span>
      <input
        className="input"
        placeholder={t('mailFilters.server.placeholder')}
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
        {t('common:actions.tryAgain')}
      </button>
    </div>
  )
}

/** The rest of the script (not Hubbub's rules), and changing it as text */
function OwnRules({ rest, onSave }: { rest: string; onSave: (text: string) => Promise<boolean> }) {
  const { t } = useTranslation(['settings', 'common'])
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const text = rest.replace(/\r\n/g, '\n').trim()
  if (editing === null)
    return (
      <div className="mf-own">
        <div className="mf-own-head">
          <span>{hasOwnRules(rest) ? t('mailFilters.own.titleRunsFirst') : t('mailFilters.own.title')}</span>
          <button className="link-btn" onClick={() => setEditing(text)}>
            {text ? t('common:actions.edit') : t('mailFilters.own.writeSome')}
          </button>
        </div>
        {text ? (
          <pre className="mf-script">{text}</pre>
        ) : (
          <p className="imap-note">{t('mailFilters.own.nothing')}</p>
        )}
      </div>
    )
  return (
    <div className="mf-own">
      <div className="mf-own-head">
        <span>{t('mailFilters.own.title')}</span>
      </div>
      <textarea
        className="input mf-script-edit"
        rows={10}
        spellCheck={false}
        value={editing}
        onChange={(e) => setEditing(e.target.value)}
      />
      <div className="mf-buttons">
        <span className="mf-problem">{t('mailFilters.own.checked')}</span>
        <button className="btn btn-tertiary" onClick={() => setEditing(null)}>
          {t('common:actions.cancel')}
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
          {busy ? t('common:status.saving') : t('common:actions.save')}
        </button>
      </div>
    </div>
  )
}
