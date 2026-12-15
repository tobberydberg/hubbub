import type { MailSummary, OutgoingAttachment } from '@shared/mail'
import {
  mailBackend,
  onMailServer,
  toOutgoing,
  type DraftRef,
  type MailBackendKind,
  type Sending
} from '@renderer/api/mail'
import { t } from '@renderer/i18n'
import { isConnectionError } from '@renderer/lib/connection'
import {
  outboxLabel,
  queueLane,
  readSending,
  SEND_KIND,
  sendOutcome,
  storeSending,
  type OutboxData,
  type StoredSending,
  checkSent,
  saysMaybeSent
} from '@renderer/lib/mail-outbox'
import { withoutChange, type PendingChange, type ReplayOutcome } from '@renderer/lib/offline-queue'
import type { ComposeAttachment } from '@renderer/store/mail'
import { cacheGet, cacheRemove, editQueue, queueChange } from './offline'
import { withPassphrases } from './passphrase'

// The Outbox: a message sent while offline, or while its server can't be reached, waits here and goes
// when the server can be reached, in order with the other changes made offline. For a mail server
// account it's put together, signed and encrypted right away (a key's passphrase is asked for then, as
// when sending), and kept so; Nextcloud Mail gets it as written and signs and encrypts it as it sends it.
// One that couldn't be sent stays with the reason, to try again, change or take back.

const OUTBOX = 'outbox'

/**
 * Where a mail server account's Outbox is kept in the main process: under the server's id, or an added
 * mail account's own (it's sent with that account's settings)
 */
const keptUnder = (accountId: string, d: Pick<OutboxData, 'backend' | 'account'>): string =>
  d.backend === 'added' ? d.account : accountId

/** An error in words, without how it came from the main process */
const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** Only what's needed to find a message again */
const slim = (m: MailSummary | undefined): MailSummary | undefined => {
  if (!m) return undefined
  const { preview: _p, ...rest } = m
  return rest
}

const sizeOf = (a: OutgoingAttachment): number =>
  a.kind === 'file' ? a.data.length : 'size' in a ? (a.size ?? 0) : 0

/** Files from a message read go along as they are (they aren't kept once Hubbub quits) */
export const settledAttachments = (list: OutgoingAttachment[]): Promise<OutgoingAttachment[]> => settled(list)

async function settled(list: OutgoingAttachment[]): Promise<OutgoingAttachment[]> {
  const out: OutgoingAttachment[] = []
  for (const a of list) {
    if (a.kind !== 'cached') out.push(a)
    else {
      const data = await window.hubbub.mail.attachment(a.key, a.id, 'data')
      out.push({ kind: 'file', name: a.name, type: a.type, data })
    }
  }
  return out
}

/**
 * Puts a message in the Outbox, to send (or, `sendAt`, to send later) when the server can be reached.
 * Files from your Nextcloud are taken along when it's sent (Nextcloud Mail), or now (a mail server: then
 * they need Nextcloud to be reachable now).
 */
export async function putInOutbox(
  accountId: string,
  kind: MailBackendKind,
  mail: Sending,
  extra: { sendAt?: number; answers?: MailSummary; forwards?: MailSummary[]; replaces?: MailSummary }
): Promise<void> {
  const id = crypto.randomUUID()
  let size = mail.attachments.reduce((n, a) => n + sizeOf(a), (mail.html ?? mail.text).length)
  if (onMailServer(kind)) {
    const under = keptUnder(accountId, { backend: kind, account: mail.account })
    try {
      size = await withPassphrases(() => window.hubbub.mail.outboxKeep(under, id, toOutgoing(mail)))
    } catch (err) {
      if (isConnectionError(err) && mail.attachments.some((a) => a.kind === 'nextcloud'))
        throw new Error(t('notices:outbox.nextcloudFiles'))
      throw err
    }
  } else {
    const stored = storeSending({ ...mail, attachments: await settled(mail.attachments) })
    if (!(await window.hubbub.offline.put(accountId, OUTBOX, id, stored)))
      throw new Error(t('notices:outbox.tooLarge'))
  }
  const data: OutboxData = {
    backend: kind,
    id,
    account: mail.account,
    identityId: mail.identity.id,
    from: mail.from,
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject,
    queuedAt: Date.now(),
    ...(extra.sendAt ? { sendAt: extra.sendAt } : {}),
    size,
    attachments: mail.attachments.map((a) => ({ name: a.name, size: sizeOf(a) })),
    ...(mail.security && (mail.security.sign || mail.security.encrypt) ? { security: mail.security } : {}),
    ...(extra.answers ? { answers: slim(extra.answers) } : {}),
    ...(extra.forwards?.length ? { forwards: extra.forwards.map((m) => slim(m) as MailSummary) } : {}),
    ...(extra.replaces ? { replaces: slim(extra.replaces) } : {}),
    ...(onMailServer(kind) && mail.draft ? { draft: mail.draft } : {}),
    ...(mail.messageId ? { messageId: mail.messageId } : {}),
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references?.length ? { references: mail.references } : {}),
    ...(mail.receipt ? { receipt: true } : {})
  }
  await queueChange(accountId, {
    target: `outbox:${id}`,
    kind: SEND_KIND,
    op: 'create',
    label: outboxLabel(data),
    data,
    lane: queueLane(kind)
  })
}

/**
 * Sends a message from the Outbox. One the server refuses stays there with the reason (held), but for
 * one Nextcloud Mail took and keeps trying itself.
 */
export async function replayOutbox(accountId: string, change: PendingChange): Promise<ReplayOutcome> {
  const d = change.data as OutboxData
  const inner = mailBackend(accountId, d.backend)
  try {
    if (onMailServer(d.backend)) {
      await window.hubbub.mail.outboxSend(keptUnder(accountId, d), d.id)
      if (d.draft) await inner.deleteDraft(d.draft as DraftRef).catch(() => undefined)
    } else {
      const stored = await cacheGet<StoredSending>(accountId, OUTBOX, d.id)
      if (!stored) return { failed: t('notices:outbox.notKeptAnyMore') }
      const kept = readSending<Sending>(stored)
      // The address as Nextcloud Mail has it now (its alias and certificate may have changed meanwhile)
      const now = (await inner.accounts().catch(() => []))
        .find((a) => a.id === kept.account)
        ?.identities.find((i) => i.id === kept.identity.id)
      const mail = now ? { ...kept, identity: now } : kept
      if (d.sendAt && d.sendAt > Date.now()) await inner.schedule(mail, d.sendAt)
      // Microsoft's is put together, signed and encrypted here as it goes
      else if (d.backend === 'graph') await withPassphrases(() => inner.send(mail))
      else await inner.send(mail)
      await cacheRemove(accountId, OUTBOX, d.id)
    }
  } catch (err) {
    const text = errorText(err)
    const outcome = sendOutcome(err, d.backend, isConnectionError)
    // Nothing was handed over: it stays, and goes when the server can be reached
    if (outcome === 'not-sent') throw err
    // Nextcloud Mail has it, and tries again itself
    if (outcome === 'with-server') {
      await cacheRemove(accountId, OUTBOX, d.id)
      return { failed: text }
    }
    // The try ended without an answer: the server may have it. It isn't tried again by itself (that
    // could send it twice); it stays with the reason, for the user to look in Sent and decide. (A mail
    // server's Sent is looked at in the main process before it says so.)
    if (outcome === 'maybe-sent') {
      // The main process's own words for a mail server's errors say it already
      const said = saysMaybeSent(text)
      const why = text.replace(/[.:]\s*$/, '')
      return {
        held: t(said ? 'notices:outbox.held' : 'notices:outbox.heldMaybeSent', {
          why,
          check: checkSent()
        })
      }
    }
    return { held: text }
  }
  if (d.answers) void inner.setFlags([d.answers], { answered: true }).catch(() => undefined)
  if (d.forwards?.length) void inner.setFlags(d.forwards, { forwarded: true }).catch(() => undefined)
  if (d.replaces) void inner.remove([d.replaces]).catch(() => undefined)
  return 'done'
}

/** A message in the Outbox as written, to read it or write on it */
export interface OutboxMessage {
  html: string
  text: string
  plain: boolean
  attachments: ComposeAttachment[]
  draft?: DraftRef
}

/** Reads a message in the Outbox (your own copy of an encrypted one is opened with your key) */
export async function openOutbox(accountId: string, d: OutboxData): Promise<OutboxMessage> {
  if (onMailServer(d.backend)) {
    const body = await withPassphrases(() => window.hubbub.mail.outboxOpen(keptUnder(accountId, d), d.id))
    return {
      html: body.html,
      text: body.text,
      plain: body.plain,
      attachments: body.attachments
        .filter((a) => !a.inline)
        .map((a) => ({
          uid: crypto.randomUUID(),
          kind: 'cached',
          name: a.name,
          type: a.type,
          key: body.key,
          id: a.id,
          size: a.size
        }))
    }
  }
  const stored = await cacheGet<StoredSending>(accountId, OUTBOX, d.id)
  if (!stored) throw new Error(t('notices:outbox.notKept'))
  const mail = readSending<Sending>(stored)
  return {
    html: mail.html ?? '',
    text: mail.text,
    plain: !mail.html,
    attachments: mail.attachments.map((a) => ({ ...a, uid: crypto.randomUUID(), size: sizeOf(a) })),
    ...(mail.draft ? { draft: mail.draft } : {})
  }
}

/** Takes a message out of the Outbox, not sent */
export async function dropFromOutbox(accountId: string, change: PendingChange): Promise<void> {
  const d = change.data as OutboxData
  await editQueue(accountId, (queue) => withoutChange(queue, change.id))
  if (onMailServer(d.backend))
    await window.hubbub.mail.outboxDrop(keptUnder(accountId, d), d.id).catch(() => undefined)
  else await cacheRemove(accountId, OUTBOX, d.id)
}
