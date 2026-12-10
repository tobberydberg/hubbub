import { describe, expect, it, vi } from 'vitest'
import type { MailFolder, MailSummary } from '@shared/mail'
import type { MailBackend } from './mail'
import type { MsAccountInfo } from '@shared/microsoft'
import { useMicrosoft } from '@renderer/store/microsoft'
import { msMailGone, withMicrosoftMail } from './mail-graph'

// The server's own mail and its Microsoft accounts' as one backend: each request goes to the one the
// account, folder or message belongs to.

function fake(kind: MailBackend['kind'], accounts: string[]): MailBackend {
  const calls: unknown[][] = []
  const handler = {
    get(_: unknown, prop: string) {
      if (prop === 'kind') return kind
      if (prop === 'sends') return { pgp: kind !== 'nextcloud', smime: true }
      if (prop === 'calls') return calls
      if (prop === 'accounts')
        return async () => accounts.map((id) => ({ id, email: `${id}@x`, name: id, identities: [] }))
      if (prop === 'copy' && kind === 'nextcloud') return undefined
      return vi.fn(async (...args: unknown[]) => {
        calls.push([prop, ...args])
      })
    }
  }
  return new Proxy({}, handler) as MailBackend
}

const msg = (account: string, id: string): MailSummary =>
  ({
    id,
    account,
    folder: 'f',
    subject: '',
    from: [],
    to: [],
    cc: [],
    date: 0,
    labels: []
  }) as unknown as MailSummary

describe('withMicrosoftMail', () => {
  it('lists the server’s accounts and the Microsoft accounts shown', async () => {
    const both = withMicrosoftMail(fake('nextcloud', ['1']), fake('graph', ['ms:a', 'ms:b']), () => ({
      accounts: ['a'],
      onlyMs: false
    }))
    expect((await both.accounts()).map((a) => a.id)).toEqual(['1', 'ms:a'])
    expect(both.kind).toBe('nextcloud')
  })

  it('shows only the Microsoft account in its hub, and its way of sending', async () => {
    const own = fake('nextcloud', ['1'])
    const hub = withMicrosoftMail(own, fake('graph', ['ms:a']), () => ({ accounts: ['a'], onlyMs: true }))
    expect((await hub.accounts()).map((a) => a.id)).toEqual(['ms:a'])
    expect(hub.kind).toBe('graph')
    expect(hub.sends.pgp).toBe(true)
  })

  it('keeps the Microsoft accounts when the server’s own mail fails', async () => {
    const own = fake('imap', [])
    own.accounts = async () => {
      throw new Error('refused')
    }
    const both = withMicrosoftMail(own, fake('graph', ['ms:a']), () => ({ accounts: ['a'], onlyMs: false }))
    expect((await both.accounts()).map((a) => a.id)).toEqual(['ms:a'])
  })

  it('sends each change to the backend of its messages', async () => {
    const own = fake('imap', ['1'])
    const ms = fake('graph', ['ms:a'])
    const both = withMicrosoftMail(own, ms, () => ({ accounts: ['a'], onlyMs: false }))
    await both.setFlags([msg('1', 'x'), msg('ms:a', 'y'), msg('ms:a', 'z')], { seen: true })
    const calls = (b: MailBackend): unknown[][] => (b as unknown as { calls: unknown[][] }).calls
    expect(calls(own)).toEqual([['setFlags', [msg('1', 'x')], { seen: true }]])
    expect(calls(ms)).toEqual([['setFlags', [msg('ms:a', 'y'), msg('ms:a', 'z')], { seen: true }]])
    await both.list({ account: 'ms:a', id: 'inbox' } as MailFolder, undefined, null)
    expect(calls(ms).at(-1)?.[0]).toBe('list')
    await both.deleteDraft({ kind: 'graph', account: 'ms:a', id: 'd' })
    expect(calls(ms).at(-1)?.[0]).toBe('deleteDraft')
  })
})

describe('msMailGone', () => {
  it('is a Microsoft account’s mail whose account was removed', () => {
    useMicrosoft.setState({ accounts: [{ id: 'a' } as MsAccountInfo] })
    expect(msMailGone('ms:a')).toBe(false)
    expect(msMailGone('ms:b')).toBe(true)
    // Other mail accounts are never "gone" this way
    expect(msMailGone('3')).toBe(false)
    useMicrosoft.setState({ accounts: [] })
  })
})
