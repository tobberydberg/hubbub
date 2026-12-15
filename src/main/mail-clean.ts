import {
  isAddedMail,
  type MailAddress,
  type MailSource,
  type OutgoingAttachment,
  type OutgoingMail
} from '@shared/mail'

// A message to send comes from the window: here it's made what it says it is, so that nothing in it can
// be taken by the mail library as a file to read or an address to fetch (it takes {path} and {href} for
// a text, which the window must never be able to ask for).

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const address = (a: unknown): MailAddress => {
  const x = (a ?? {}) as { email?: unknown; name?: unknown }
  const name = str(x.name)
  return { email: str(x.email), ...(name ? { name } : {}) }
}

const addresses = (list: unknown): MailAddress[] =>
  (Array.isArray(list) ? list : []).map(address).filter((a) => a.email)

function source(v: unknown): MailSource | null {
  const s = (v ?? {}) as Record<string, unknown>
  if (s.kind === 'imap' && typeof s.folder === 'string' && Number.isInteger(s.uid))
    return {
      kind: 'imap',
      folder: s.folder,
      uid: s.uid as number,
      ...(typeof s.account === 'string' && isAddedMail(s.account) ? { account: s.account } : {})
    }
  if (s.kind === 'nextcloud' && Number.isInteger(s.id)) return { kind: 'nextcloud', id: s.id as number }
  if (s.kind === 'graph' && typeof s.ms === 'string' && typeof s.id === 'string')
    return { kind: 'graph', ms: s.ms, id: s.id }
  return null
}

function attachment(a: unknown): OutgoingAttachment | null {
  const x = (a ?? {}) as Record<string, unknown>
  const size = typeof x.size === 'number' ? { size: x.size } : {}
  switch (x.kind) {
    case 'file':
      if (!(x.data instanceof Uint8Array)) return null
      return { kind: 'file', name: str(x.name), type: str(x.type), data: x.data }
    case 'nextcloud':
      return {
        kind: 'nextcloud',
        name: str(x.name),
        type: str(x.type),
        path: str(x.path),
        ...size,
        ...(typeof x.accountId === 'string' && x.accountId ? { accountId: x.accountId } : {})
      }
    case 'cached':
      return { kind: 'cached', name: str(x.name), type: str(x.type), key: str(x.key), id: str(x.id), ...size }
    case 'message': {
      const from = source(x.source)
      if (!from) return null
      return {
        kind: 'message',
        name: str(x.name),
        source: from,
        ...(typeof x.accountId === 'string' ? { accountId: x.accountId } : {})
      }
    }
    default:
      return null
  }
}

/** A Message-ID as Hubbub makes them: nothing that could add a header line */
const MESSAGE_ID = /^<[\w.+-]{1,120}@[\w.-]{1,190}>$/

/** A message from the window with every text a text, every list a list, and nothing else */
export function cleanOutgoing(mail: OutgoingMail): OutgoingMail {
  const m = (mail ?? {}) as unknown as Record<string, unknown>
  const sec = m.security as OutgoingMail['security'] | undefined
  const references = (Array.isArray(m.references) ? m.references : []).filter(
    (r): r is string => typeof r === 'string'
  )
  return {
    from: address(m.from),
    ...(typeof m.replyTo === 'string' && m.replyTo ? { replyTo: m.replyTo } : {}),
    to: addresses(m.to),
    cc: addresses(m.cc),
    bcc: addresses(m.bcc),
    subject: str(m.subject),
    ...(typeof m.html === 'string' && m.html ? { html: m.html } : {}),
    text: str(m.text),
    ...(typeof m.inReplyTo === 'string' && m.inReplyTo ? { inReplyTo: m.inReplyTo } : {}),
    ...(references.length ? { references } : {}),
    ...(typeof m.messageId === 'string' && MESSAGE_ID.test(m.messageId) ? { messageId: m.messageId } : {}),
    attachments: (Array.isArray(m.attachments) ? m.attachments : [])
      .map(attachment)
      .filter((a): a is OutgoingAttachment => !!a),
    ...(m.receipt ? { receipt: true } : {}),
    ...(sec && typeof sec === 'object'
      ? {
          security: {
            protocol: sec.protocol === 'smime' ? 'smime' : 'pgp',
            sign: !!sec.sign,
            encrypt: !!sec.encrypt
          }
        }
      : {})
  }
}
