// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MailAccountInfo } from '@shared/mail'
import type { NcSenderAddress } from '@renderer/lib/mail-signature'
import type { SignatureSet } from '@renderer/lib/mail-signatures'
import { usePrefs } from '@renderer/store/prefs'
import { changeSignatures, type NcSaved, type SignatureOwner } from './mail-signatures'

// A mail server account's address that Nextcloud Mail also has: the signature for new messages is saved
// there a moment after it changes, Nextcloud Mail's own is taken in (not wiped out) when keeping it there is
// turned on with none here, and a failure says so in a notice (Settings may be closed by then).

const h = vi.hoisted(() => ({
  toasts: [] as { text: string; kind?: string }[],
  nc: [] as NcSenderAddress[],
  saved: [] as { to: NcSenderAddress; signature: string }[],
  fail: null as string | null
}))

vi.mock('@renderer/store/app', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/store/app')>()),
  showToast: (text: string, kind?: string) => void h.toasts.push({ text, kind })
}))
vi.mock('@renderer/api/mail-signatures', () => ({
  ncSenderAddresses: async () => h.nc,
  saveNcSignature: async (_accountId: string, to: NcSenderAddress, signature: string) => {
    if (h.fail) throw new Error(h.fail)
    h.saved.push({ to, signature })
  }
}))
vi.mock('@renderer/api/mail-graph', () => ({ isMsMail: () => false }))
vi.mock('./mail-invitations', () => ({ sourceOf: () => 'imap' }))

const EMAIL = 'alice@example.test'
const account: MailAccountInfo = {
  id: 'server-1',
  email: EMAIL,
  name: 'Alice Test',
  identities: [{ id: 'account', name: 'Alice Test', email: EMAIL }]
}
const owner: SignatureOwner = { accountId: 'server-1', account, identity: account.identities[0] }
const ncAddress = (signature: string): NcSenderAddress => ({
  email: EMAIL,
  name: 'Alice Test',
  account: 1,
  signature
})

const kept = (): SignatureSet => usePrefs.getState().mailSignatures[EMAIL]
const start = (set: SignatureSet): void => usePrefs.getState().set({ mailSignatures: { [EMAIL]: set } })
/** Changes them, and waits for Nextcloud Mail */
async function change(fn: (s: SignatureSet) => SignatureSet): Promise<NcSaved | undefined> {
  let result: NcSaved | undefined
  changeSignatures(owner, fn, (r) => (result = r))
  await vi.advanceTimersByTimeAsync(1600)
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
  h.toasts = []
  h.saved = []
  h.fail = null
  h.nc = [ncAddress('<b>Alice Test</b><br>Design')]
})
afterEach(() => vi.useRealTimers())

describe('signatures kept in Nextcloud Mail too', () => {
  it('turned on with none here: Nextcloud Mail’s is taken in, not wiped out', async () => {
    start({ list: [], forNew: null, forReplies: null })
    const r = await change((s) => ({ ...s, alsoNextcloud: true }))
    expect(r).toEqual({ ok: true, took: true })
    expect(h.saved).toEqual([])
    expect(kept().list).toHaveLength(1)
    expect(kept().list[0].html).toBe('<b>Alice Test</b><br>Design')
    expect(kept().forNew).toBe(kept().list[0].id)
    expect(kept().forReplies).toBe(kept().list[0].id)
  })

  it('turned on with one here: that one is saved there', async () => {
    start({ list: [{ id: 'a', name: 'Work', html: 'Alice, Work' }], forNew: 'a', forReplies: 'a' })
    expect(await change((s) => ({ ...s, alsoNextcloud: true }))).toEqual({ ok: true })
    expect(h.saved.map((x) => x.signature)).toEqual(['Alice, Work'])
  })

  it('a change to the one for new messages is saved once, a moment after the last', async () => {
    start({
      list: [{ id: 'a', name: 'Work', html: 'Alice' }],
      forNew: 'a',
      forReplies: 'a',
      alsoNextcloud: true
    })
    const edit = (html: string) => (s: SignatureSet) => ({ ...s, list: [{ ...s.list[0], html }] })
    changeSignatures(owner, edit('Alice T'))
    await vi.advanceTimersByTimeAsync(500)
    await change(edit('Alice Test'))
    expect(h.saved.map((x) => x.signature)).toEqual(['Alice Test'])
  })

  it('a new name stays in Hubbub', async () => {
    start({
      list: [{ id: 'a', name: 'Work', html: 'Alice' }],
      forNew: 'a',
      forReplies: 'a',
      alsoNextcloud: true
    })
    expect(await change((s) => ({ ...s, list: [{ ...s.list[0], name: 'Office' }] }))).toBeUndefined()
    expect(h.saved).toEqual([])
  })

  it('a failure is said in a notice too', async () => {
    start({
      list: [{ id: 'a', name: 'Work', html: 'Alice' }],
      forNew: 'a',
      forReplies: 'a',
      alsoNextcloud: true
    })
    h.fail = 'HTTP 413'
    const r = await change((s) => ({ ...s, list: [{ ...s.list[0], html: 'Alice Test' }] }))
    expect(r).toEqual({ ok: false, error: 'HTTP 413' })
    expect(h.toasts).toHaveLength(1)
    expect(h.toasts[0].kind).toBe('error')
    expect(h.toasts[0].text).toContain('HTTP 413')
  })

  it('an address Nextcloud Mail doesn’t have: said, nothing saved', async () => {
    h.nc = []
    start({ list: [{ id: 'a', name: 'Work', html: 'Alice' }], forNew: 'a', forReplies: 'a' })
    const r = await change((s) => ({ ...s, alsoNextcloud: true }))
    expect(r?.ok).toBe(false)
    expect(h.saved).toEqual([])
    expect(h.toasts).toHaveLength(1)
  })
})
