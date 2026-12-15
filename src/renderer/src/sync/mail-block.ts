import { isAddedMail, type MailSummary } from '@shared/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { t } from '@renderer/i18n'
import {
  BLOCK_RULE_ID,
  blockDoubt,
  blockedBy,
  blocks,
  blockValue,
  domainOf,
  graphBlockRule,
  isDomainBlock,
  withBlock,
  type BlockedSender,
  type BlockWhere
} from '@renderer/lib/mail-block'
import { parseQuery } from '@renderer/lib/mail-query'
import { buildRules, parseRules, type MailRule } from '@renderer/lib/sieve-rules'
import { setApp, showToast } from '@renderer/store/app'
import { mailOf } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf, folderOfMessage, moveToJunk, ownAddresses, roleFolder } from './mail'
import { mailRules, rulesMailAccount, saveMailRules } from './mail-rules'
import { graph, graphGet } from './microsoft'

// Blocking a sender from Mail (a message's menu): their mail in the folder goes to Junk, and so does their
// new mail, by a rule where the mail server can keep one (see lib/mail-block.ts), else by Hubbub while it
// runs. The blocks are listed in Settings → Mail → Invitations and rules → Blocked senders, to undo.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export const blockedOf = (accountId: string): BlockedSender[] =>
  usePrefs.getState().mailBlocked[accountId] ?? []

function keep(accountId: string, list: BlockedSender[]): void {
  const prefs = usePrefs.getState()
  prefs.set({ mailBlocked: { ...prefs.mailBlocked, [accountId]: list } })
}

/** The block a message's sender falls under, if any */
export const blockOf = (accountId: string, m: MailSummary): BlockedSender | undefined =>
  blockedBy(blockedOf(accountId), m.account, m.from[0]?.email)

/** The Sieve folder name of an account's Junk folder (made when there's none) */
async function junkPath(accountId: string, account: string): Promise<string> {
  const known = roleFolder(accountId, account, 'junk')
  if (known) return known.path
  return (await backendOf(accountId).ensureRole(account, 'junk')).path
}

/**
 * An added mail account's own Sieve script (on its own mail server, ManageSieve), changed: Hubbub's rules
 * in it as the change makes them, the rest kept as it is
 */
async function changeAddedScript(account: string, change: (rules: MailRule[]) => MailRule[]): Promise<void> {
  const got = await window.hubbub.imap.sieveScripts(account)
  const own = parseRules(got.script)
  await window.hubbub.imap.saveSieveScript(account, buildRules(change(own.rules), own.rest))
}

/** Puts the block where it's kept: the Sieve script, Outlook's inbox rules, or (failing those) Hubbub */
async function keepBlock(
  accountId: string,
  account: string,
  value: string
): Promise<{ where: BlockWhere; ruleId?: string }> {
  const name = t('mail:block.ruleName')
  if (isMsMail(account)) {
    const ms = account.slice('ms:'.length)
    try {
      const junk = await graphGet<{ id: string }>(ms, '/me/mailFolders/junkemail', { $select: 'id' })
      const rule = await graph<{ id: string }>(ms, {
        method: 'POST',
        path: '/me/mailFolders/inbox/messageRules',
        body: graphBlockRule(value, junk.id, t('mail:block.graphRuleName', { value }))
      })
      return { where: 'graph', ruleId: rule.id }
    } catch (err) {
      // Outlook's rules need a permission Hubbub may not have been given: Hubbub does it instead
      window.hubbub.diagnostics.log('warn', `Blocking: no Outlook rule made (${errorText(err)})`)
      return { where: 'hubbub' }
    }
  }
  // An added account: a rule on its own mail server, where it has a filter server
  if (isAddedMail(account)) {
    try {
      const junk = await junkPath(accountId, account)
      await changeAddedScript(account, (rules) => withBlock(rules, value, true, junk, name))
      return { where: 'sieve' }
    } catch (err) {
      window.hubbub.diagnostics.log('warn', `Blocking: no Sieve rule made (${errorText(err)})`)
      return { where: 'hubbub' }
    }
  }
  if ((await rulesMailAccount(accountId)) === account) {
    try {
      const rules = await mailRules(accountId)
      const saved = await saveMailRules(
        accountId,
        withBlock(rules, value, true, await junkPath(accountId, account), name)
      )
      if (saved) return { where: 'sieve' }
    } catch (err) {
      window.hubbub.diagnostics.log('warn', `Blocking: no Sieve rule made (${errorText(err)})`)
    }
  }
  return { where: 'hubbub' }
}

/** Their mail in the folder the message is in (those read so far, and those the server finds) */
async function mailFrom(accountId: string, m: MailSummary, value: string): Promise<MailSummary[]> {
  const folder = folderOfMessage(accountId, m)
  const loaded = (mailOf(accountId)?.list?.messages ?? []).filter(
    (x) => x.account === m.account && x.folder === m.folder && blocks(value, x.from[0]?.email)
  )
  const found = folder
    ? await backendOf(accountId)
        .list(folder, undefined, parseQuery(`from:${isDomainBlock(value) ? domainOf(value) : value}`))
        .then((r) => r.messages.filter((x) => blocks(value, x.from[0]?.email)))
        .catch(() => [])
    : []
  const byKey = new Map([...loaded, ...found, m].map((x) => [`${x.folder}/${x.id}`, x]))
  return [...byKey.values()]
}

async function block(accountId: string, m: MailSummary, value: string): Promise<void> {
  const { where, ruleId } = await keepBlock(accountId, m.account, value)
  keep(accountId, [
    ...blockedOf(accountId).filter((b) => !(b.account === m.account && b.value === value)),
    { value, account: m.account, where, ...(ruleId ? { ruleId } : {}), at: Date.now() }
  ])
  const who = isDomainBlock(value) ? t('mail:block.everyoneAt', { domain: value.slice(1) }) : value
  const folder = folderOfMessage(accountId, m)
  const moving = folder?.role === 'junk' ? [] : await mailFrom(accountId, m, value)
  const said = (count: number): string =>
    where === 'hubbub'
      ? t('notices:mail.blockedHere', { who, count })
      : t('notices:mail.blocked', { who, count })
  if (moving.length) await moveToJunk(accountId, moving, said)
  else
    showToast(
      where === 'hubbub' ? t('notices:mail.blockedHereNone', { who }) : t('notices:mail.blockedNone', { who })
    )
}

/** Blocks a message's sender (or everyone at their domain), asking first when that's a lot of people */
export function blockSender(accountId: string, m: MailSummary, domain: boolean): void {
  const email = m.from[0]?.email
  if (!email?.includes('@')) return
  const value = blockValue(email, domain)
  const doubt = blockDoubt(value, ownAddresses(accountId))
  if (doubt === 'own-address') return showToast(t('notices:mail.blockOwn'), 'error')
  const run = (): void =>
    void block(accountId, m, value).catch((err: unknown) =>
      showToast(t('notices:mail.blockFailed', { error: errorText(err) }), 'error')
    )
  if (!doubt) return run()
  const d = value.slice(1)
  setApp({
    modal: {
      type: 'confirm',
      title: t('mail:block.askTitle', { domain: d }),
      body:
        doubt === 'own-domain'
          ? t('mail:block.askOwn', { domain: d })
          : t('mail:block.askFree', { domain: d }),
      confirmLabel: t('mail:block.askConfirm'),
      danger: true,
      onConfirm: run
    }
  })
}

/** Takes a block away (its rule too); mail already in Junk stays there */
export async function unblockSender(accountId: string, b: BlockedSender): Promise<void> {
  try {
    if (b.where === 'sieve' && isAddedMail(b.account)) {
      await changeAddedScript(b.account, (rules) => withBlock(rules, b.value, false, '', ''))
    } else if (b.where === 'sieve') {
      const rules = await mailRules(accountId)
      if (rules.some((r) => r.id === BLOCK_RULE_ID)) {
        const saved = await saveMailRules(accountId, withBlock(rules, b.value, false, '', ''))
        if (!saved) return
      }
    } else if (b.where === 'graph' && b.ruleId && isMsMail(b.account)) {
      await graph(b.account.slice('ms:'.length), {
        method: 'DELETE',
        path: `/me/mailFolders/inbox/messageRules/${encodeURIComponent(b.ruleId)}`
      }).catch((err: unknown) => {
        // Taken away in Outlook already
        if (!/404|not ?found/i.test(errorText(err))) throw err
      })
    }
    keep(
      accountId,
      blockedOf(accountId).filter((x) => !(x.account === b.account && x.value === b.value))
    )
    showToast(
      t('notices:mail.unblocked', {
        who: isDomainBlock(b.value) ? t('mail:block.everyoneAt', { domain: b.value.slice(1) }) : b.value
      })
    )
  } catch (err) {
    showToast(t('notices:mail.unblockFailed', { error: errorText(err) }), 'error')
  }
}

/**
 * New mail from blocked senders, which Hubbub moves to Junk itself (where the server had no rule for it,
 * or it came before the rule did): moved quietly; the rest is returned, to be told about
 */
export function setAsideBlocked(accountId: string, arrived: MailSummary[]): MailSummary[] {
  const list = blockedOf(accountId)
  if (!list.length) return arrived
  const blocked = arrived.filter((m) => blockedBy(list, m.account, m.from[0]?.email))
  if (!blocked.length) return arrived
  void moveToJunk(accountId, blocked, (count) => t('notices:mail.blockedMoved', { count }))
  return arrived.filter((m) => !blocked.includes(m))
}
