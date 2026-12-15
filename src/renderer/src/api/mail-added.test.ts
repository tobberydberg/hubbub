import { describe, expect, it, vi } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import type { MailBackend, Sending } from './mail'
import { addedMailBackend, withAddedMail } from './mail-added'

// Mail accounts added in Hubbub as one backend beside a server's own: each request goes to the account
// the folder, message or draft is of; the server's own mail failing leaves them shown.

const A = 'added-aaaaaaaaaaaa'
const B = 'added-bbbbbbbbbbbb'

type Fake = MailBackend & { calls: unknown[][] }

function fake(kind: MailBackend['kind'], accounts: string[], fail = false): Fake {
  const calls: unknown[][] = []
  const handler = {
    get(_: unknown, prop: string) {
      if (prop === 'kind') return kind
      if (prop === 'sends') return { pgp: kind !== 'nextcloud', smime: true }
      if (prop === 'calls') return calls
      if (prop === 'accounts')
        return async () => {
          if (fail) throw new Error('unreachable')
          return accounts.map((id) => ({
            id,
            email: `${id}@x.example`,
            name: id,
            identities: [{ id: 'account', email: `${id}@x.example`, name: id }]
          }))
        }
      if (prop === 'scheduled')
        return async () =>
          accounts.map((id) => ({ id: `s-${id}`, account: id, subject: '', to: [], sendAt: 1 }))
      if (prop === 'copy' && kind === 'nextcloud') return undefined
      if (prop === 'storeDraft' && kind !== 'nextcloud') return undefined
      return vi.fn(async (...args: unknown[]) => {
        calls.push([prop, ...args])
        return null
      })
    }
  }
  return new Proxy({}, handler) as Fake
}

const msg = (account: string, id: string): MailSummary =>
  ({
    id,
    account,
    folder: 'INBOX',
    subject: '',
    from: [],
    to: [],
    cc: [],
    date: 0,
    labels: []
  }) as unknown as MailSummary

const folder = (account: string): MailFolder => ({
  id: 'INBOX',
  account,
  path: 'INBOX',
  delimiter: '/',
  role: 'inbox',
  unread: 0,
  selectable: true
})

const sending = (account: string): Sending =>
  ({
    account,
    identity: { id: 'account', email: 'a@x.example', name: '' },
    from: { email: 'a@x.example' },
    to: [],
    cc: [],
    bcc: [],
    subject: 's',
    text: '',
    attachments: [{ kind: 'nextcloud', name: 'f.pdf', type: 'application/pdf', path: '/f.pdf' }]
  }) as unknown as Sending

describe('addedMailBackend', () => {
  const each: Record<string, Fake> = { [A]: fake('imap', [A]), [B]: fake('imap', [B]) }
  const added = addedMailBackend(
    's1',
    () => [A, B],
    (id) => each[id]
  )

  it('lists the accounts shown, each from its own', async () => {
    expect((await added.accounts()).map((a) => a.id)).toEqual([A, B])
    expect(added.kind).toBe('added')
  })

  it('sends each request to the account it’s of, messages split by account', async () => {
    await added.list(folder(B), undefined, null)
    await added.setFlags([msg(A, '1'), msg(B, '2'), msg(A, '3')], { seen: true })
    expect(each[B].calls[0][0]).toBe('list')
    expect(each[A].calls.at(-1)).toEqual(['setFlags', [msg(A, '1'), msg(A, '3')], { seen: true }])
    expect(each[B].calls.at(-1)).toEqual(['setFlags', [msg(B, '2')], { seen: true }])
  })

  it('sends Nextcloud files from the server whose Mail it’s written in', async () => {
    await added.send(sending(A))
    const sent = each[A].calls.at(-1)?.[1] as Sending
    expect(sent.attachments[0]).toMatchObject({ kind: 'nextcloud', accountId: 's1' })
  })

  it('finds a draft’s account by its reference', async () => {
    await added.deleteDraft({ kind: 'imap', folder: 'Drafts', uid: 4, account: B })
    expect(each[B].calls.at(-1)).toEqual([
      'deleteDraft',
      { kind: 'imap', folder: 'Drafts', uid: 4, account: B }
    ])
  })

  it('keeps labels and mailbox size with each account', async () => {
    await added.setLabelColor!(B, '$label1', '#123456')
    await added.quota!(A)
    expect(each[B].calls.at(-1)).toEqual(['setLabelColor', B, '$label1', '#123456'])
    expect(each[A].calls.at(-1)).toEqual(['quota', A])
  })

  it('gathers every account’s messages to send later', async () => {
    expect((await added.scheduled()).map((s) => s.account)).toEqual([A, B])
  })

  it('refuses what isn’t an added account’s', async () => {
    expect(() => added.folders('7')).toThrow()
  })
})

describe('withAddedMail', () => {
  it('lists the server’s accounts first, then the added ones shown', async () => {
    const all = withAddedMail(fake('nextcloud', ['7']), fake('added', [A, B]), () => [B])
    expect((await all.accounts()).map((a) => a.id)).toEqual(['7', B])
    expect(all.kind).toBe('nextcloud')
  })

  it('keeps the added accounts when the server’s own mail fails, and fails without them', async () => {
    const all = withAddedMail(fake('nextcloud', ['7'], true), fake('added', [A]), () => [A])
    expect((await all.accounts()).map((a) => a.id)).toEqual([A])
    const none = withAddedMail(fake('nextcloud', ['7'], true), fake('added', [A]), () => [])
    await expect(none.accounts()).rejects.toThrow('unreachable')
  })

  it('sends requests to the server’s own or the added accounts', async () => {
    const own = fake('nextcloud', ['7'])
    const added = fake('added', [A])
    const all = withAddedMail(own, added, () => [A])
    await all.move([msg('7', '1'), msg(A, '2')], folder('7'))
    await all.send(sending(A))
    await all.deleteDraft({ kind: 'imap', folder: 'Drafts', uid: 1, account: A })
    await all.deleteDraft({ kind: 'nextcloud', id: 3 })
    expect(own.calls.map((c) => c[0])).toEqual(['move', 'deleteDraft'])
    expect(added.calls.map((c) => c[0])).toEqual(['move', 'send', 'deleteDraft'])
  })

  it('signs for an added account’s address here', async () => {
    const own = fake('nextcloud', ['7'])
    const added = fake('added', [A])
    const all = withAddedMail(own, added, () => [A])
    await all.accounts()
    await all.securityStatus({ id: 'account', email: `${A}@X.example`, name: '' }, [])
    await all.securityStatus({ id: 'account', email: '7@x.example', name: '' }, [])
    expect(added.calls.map((c) => c[0])).toEqual(['securityStatus'])
    expect(own.calls.map((c) => c[0])).toEqual(['securityStatus'])
  })

  it('asks an account’s labels and mailbox size of its own kind, and says when it has none', async () => {
    const own = fake('nextcloud', ['7'])
    const added = fake('added', [A])
    const all = withAddedMail(own, added, () => [A])
    await all.labels!(A)
    await all.quota!(A)
    await all.renameLabel!('7', 'k', 'n', '#fff', 'j')
    expect(added.calls.map((c) => c[0])).toEqual(['labels', 'quota'])
    expect(own.calls.map((c) => c[0])).toEqual(['renameLabel'])
    const bare = { ...fake('nextcloud', ['7']), labels: undefined } as unknown as MailBackend
    await expect(withAddedMail(bare, added, () => [A]).labels!('7')).rejects.toThrow()
  })

  it('lists both kinds of messages to send later, the added ones only when shown', async () => {
    const shown = { ids: [A] }
    const all = withAddedMail(fake('imap', ['s1']), fake('added', [A]), () => shown.ids)
    expect((await all.scheduled()).map((s) => s.account)).toEqual(['s1', A])
    shown.ids = []
    expect((await all.scheduled()).map((s) => s.account)).toEqual(['s1'])
  })
})
