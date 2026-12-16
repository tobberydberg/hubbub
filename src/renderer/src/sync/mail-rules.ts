import { talk, TalkError, type MailAccount } from '@renderer/api/talk'
import { withoutSenders } from '@renderer/lib/contact-rules'
import { readRules } from '@renderer/lib/sieve-parse'
import {
  addSenders,
  buildRules,
  newRuleId,
  parseRules,
  rulesFromMailFilters,
  sendersOf,
  withoutMailFilters,
  type MailRule
} from '@renderer/lib/sieve-rules'
import type { MailSummary } from '@shared/mail'
import { t } from '@renderer/i18n'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { updateMailRules, useMailRules } from '@renderer/store/mail-rules'
import { usePrefs } from '@renderer/store/prefs'
import { useMail } from '@renderer/store/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { isAddedMail } from '@shared/mail'
import { ownAddresses } from './mail'

// Mail rules (Sieve) in Hubbub: the active Sieve script read through Nextcloud Mail (its Sieve script
// editor, for its filter server) or straight from the mail server (ManageSieve), whichever is chosen or
// works. What the script holds is shown as rules where Hubbub can say it (its own, Nextcloud Mail's
// filters, and rules written by hand or by other apps); saving writes them in Hubbub's block, and keeps
// the rest as it is.

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

const MAIL = '/index.php/apps/mail/api'

async function mail<T>(
  accountId: string,
  method: 'GET' | 'PUT',
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const res = await window.hubbub.ocs<T>({ accountId, method, path: `${MAIL}${path}`, body })
  if (!res.ok) {
    const message = (res.data as { message?: string } | null)?.message
    throw new TalkError(message || res.error || `HTTP ${res.status}`, res.status)
  }
  return res.data as T
}

const sieveServer = (accountId: string): { host?: string; port?: number } | undefined =>
  usePrefs.getState().sieveServers[accountId]

export const rulesVia = (accountId: string): 'auto' | 'nextcloud' | 'imap' =>
  usePrefs.getState().mailRulesVia[accountId] ?? 'auto'

export function setRulesVia(accountId: string, via: 'auto' | 'nextcloud' | 'imap'): void {
  const prefs = usePrefs.getState()
  prefs.set({ mailRulesVia: { ...prefs.mailRulesVia, [accountId]: via } })
}

/** The Nextcloud Mail account with a filter server: the one for the mail server set up in Hubbub, else the first */
async function mailAccount(accountId: string): Promise<MailAccount | null> {
  const accounts = (
    await talk(accountId)
      .mailAccounts()
      .catch(() => [])
  ).filter((a) => a.sieveEnabled)
  const imapUser = (await window.hubbub.imap.get(accountId))?.username.toLowerCase()
  const me = useApp.getState().accounts[accountId]?.user?.email?.toLowerCase()
  return (
    accounts.find((a) => a.emailAddress.toLowerCase() === imapUser) ??
    accounts.find((a) => a.emailAddress.toLowerCase() === me) ??
    accounts[0] ??
    null
  )
}

/** Where the rules are read and written now */
async function place(
  accountId: string
): Promise<{ via: 'nextcloud'; account: MailAccount } | { via: 'imap' }> {
  const choice = rulesVia(accountId)
  if (choice === 'imap') return { via: 'imap' }
  const account = await mailAccount(accountId)
  if (account) return { via: 'nextcloud', account }
  if (choice === 'auto' && (await window.hubbub.imap.get(accountId))) return { via: 'imap' }
  throw new Error(t('notices:mailRules.noSieve'))
}

/**
 * Which of the server's mail accounts (in Mail) the Sieve script is for, by the address it's kept for;
 * null when there's no script, or it's for none of them (blocking falls back to Hubbub then)
 */
export async function rulesMailAccount(accountId: string): Promise<string | null> {
  try {
    const p = await place(accountId)
    const imap = await window.hubbub.imap.get(accountId)
    const email = (
      p.via === 'nextcloud' ? p.account.emailAddress : imap?.email || imap?.username || ''
    ).toLowerCase()
    const shown = (useMail.getState().accounts[accountId]?.accounts ?? []).filter(
      (a) => !isMsMail(a.id) && !isAddedMail(a.id)
    )
    // Nextcloud Mail's account itself, when Mail reads through it
    if (p.via === 'nextcloud' && shown.some((a) => a.id === String(p.account.id))) return String(p.account.id)
    return shown.find((a) => a.email.toLowerCase() === email)?.id ?? null
  } catch {
    return null
  }
}

async function readScript(accountId: string): Promise<{
  script: string
  extensions: string[] | null
  where: string
  folders: string[]
  via: 'nextcloud' | 'imap'
}> {
  const p = await place(accountId)
  if (p.via === 'imap') {
    const config = await window.hubbub.imap.get(accountId)
    if (!config) throw new Error(t('notices:mailRules.setUpServerFirst'))
    const got = await window.hubbub.imap.sieveScripts(accountId, sieveServer(accountId))
    const { hasPassword: _p, ...settings } = config
    const folders = (await window.hubbub.imap.test(accountId, settings).catch(() => null))?.folders ?? []
    return {
      script: got.script,
      extensions: got.extensions,
      where: t('notices:mailRules.whereServer', { where: got.where }),
      folders,
      via: 'imap'
    }
  }
  const [{ script }, { mailboxes }] = await Promise.all([
    mail<{ script: string }>(accountId, 'GET', `/sieve/active/${p.account.id}`),
    talk(accountId).mailMailboxes(p.account.id)
  ])
  return {
    script: script ?? '',
    extensions: null,
    where: t('notices:mailRules.whereNextcloud', { email: p.account.emailAddress }),
    folders: mailboxes.map((m) => m.name),
    via: 'nextcloud'
  }
}

async function writeScript(accountId: string, via: 'nextcloud' | 'imap', script: string): Promise<void> {
  if (via === 'imap') {
    await window.hubbub.imap.saveSieveScript(accountId, script, sieveServer(accountId))
    return
  }
  const account = await mailAccount(accountId)
  if (!account) throw new Error(t('notices:mailRules.noSieve'))
  await mail(accountId, 'PUT', `/sieve/active/${account.id}`, { script })
}

export async function loadMailRules(accountId: string): Promise<void> {
  updateMailRules(accountId, (r) => {
    r.status = 'loading'
    r.error = undefined
  })
  try {
    const { script, extensions, where, folders, via } = await readScript(accountId)
    // Hubbub's own rules; then Nextcloud Mail's filters, and rules written by hand, as rules too
    const own = parseRules(script)
    const fromMail = rulesFromMailFilters(own.mailFilters)
    const read = readRules(own.mailFilters.length ? withoutMailFilters(own.rest) : own.rest)
    const fromScript = [...fromMail, ...read.rules]
    updateMailRules(accountId, (r) => {
      r.status = 'ready'
      r.via = via
      r.rules = [...own.rules, ...fromScript]
      r.rest = read.rest
      r.fromScript = fromScript.length
      r.extensions = extensions
      r.where = where
      r.folders = folders
    })
  } catch (err) {
    updateMailRules(accountId, (r) => {
      r.status = 'error'
      r.error = errorText(err)
    })
  }
}

/** The rules as last read, reading them first when they haven't been */
export async function mailRules(accountId: string): Promise<MailRule[]> {
  const state = useMailRules.getState().accounts[accountId]
  if (state?.status !== 'ready') await loadMailRules(accountId)
  const now = useMailRules.getState().accounts[accountId]
  if (now?.status !== 'ready') throw new Error(now?.error ?? t('notices:mailRules.notRead'))
  return now.rules
}

/** Writes the rules (and the rest, when given); the server checks the script first. Whether it was saved */
export async function saveMailRules(
  accountId: string,
  rules: MailRule[],
  opts: { rest?: string; message?: string } = {}
): Promise<boolean> {
  const state = useMailRules.getState().accounts[accountId]
  if (!state || state.status !== 'ready' || !state.via) return false
  const rest = opts.rest ?? state.rest
  updateMailRules(accountId, (r) => {
    r.saving = true
  })
  try {
    await writeScript(accountId, state.via, buildRules(rules, rest))
    updateMailRules(accountId, (r) => {
      r.rules = rules
      r.rest = rest
      r.fromScript = 0
    })
    if (opts.message) showToast(opts.message)
    return true
  } catch (err) {
    showToast(t('notices:mailRules.notSaved', { error: errorText(err) }), 'error')
    return false
  } finally {
    updateMailRules(accountId, (r) => {
      r.saving = false
    })
  }
}

/** Adds senders to a rule (by id), or to a new rule with this name; whether it was saved */
export async function addSendersToRule(
  accountId: string,
  addresses: string[],
  target: { id: string } | { name: string; folder?: string }
): Promise<boolean> {
  const rules = await mailRules(accountId)
  if ('id' in target) {
    const rule = rules.find((r) => r.id === target.id)
    if (!rule) return false
    return saveMailRules(
      accountId,
      rules.map((r) => (r.id === target.id ? addSenders(r, addresses) : r)),
      {
        message:
          addresses.length === 1
            ? t('notices:mailRules.senderAdded', { email: addresses[0], name: rule.name })
            : t('notices:mailRules.sendersAdded', { count: addresses.length, name: rule.name })
      }
    )
  }
  const rule: MailRule = addSenders(
    {
      id: newRuleId(),
      name: target.name,
      enabled: true,
      match: 'all',
      conditions: [],
      actions: target.folder ? [{ type: 'move', folder: target.folder, create: true }] : [],
      stop: false
    },
    addresses
  )
  return saveMailRules(accountId, [...rules, rule], {
    message: t('notices:mailRules.ruleMade', { name: rule.name })
  })
}

/** Opens Settings → Mail → Rules with this rule being edited */
export function editRuleInSettings(accountId: string, rule: MailRule): void {
  updateMailRules(accountId, (r) => {
    r.focus = { id: rule.id, name: rule.name }
  })
  setApp({ modal: { type: 'settings', tab: 'mail', section: 'rules' } })
}

/**
 * Takes a contact's addresses out of a rule's senders. When none would be left (the rule would then
 * catch other mail), asks to delete the rule instead. Whether it changed
 */
export function takeOutOfRule(accountId: string, rule: MailRule, addresses: string[], name: string): void {
  const rules = useMailRules.getState().accounts[accountId]?.rules ?? []
  const changed = withoutSenders(rule, addresses)
  if (changed) {
    void saveMailRules(
      accountId,
      rules.map((r) => (r.id === rule.id ? changed : r)),
      { message: t('notices:mailRules.takenOut', { name, rule: rule.name }) }
    )
    return
  }
  setApp({
    modal: {
      type: 'confirm',
      title: t('notices:mailRules.deleteRuleTitle', { rule: rule.name }),
      body: t('notices:mailRules.deleteRuleBody', { name }),
      confirmLabel: t('notices:mailRules.deleteRule'),
      danger: true,
      onConfirm: () =>
        void saveMailRules(
          accountId,
          (useMailRules.getState().accounts[accountId]?.rules ?? rules).filter((r) => r.id !== rule.id),
          { message: t('notices:mailRules.ruleDeletedNamed', { rule: rule.name }) }
        )
    }
  })
}

/** Who sent these messages (not you), for a mail rule */
export const ruleSenders = (accountId: string, messages: MailSummary[]): string[] =>
  sendersOf(messages, ownAddresses(accountId))

/** Adds the senders of messages to a mail rule: asks which rule (or a new one) */
export function sendersToRule(accountId: string, messages: MailSummary[]): void {
  const addresses = ruleSenders(accountId, messages)
  if (addresses.length) setApp({ modal: { type: 'senders-to-rule', accountId, addresses } })
}
