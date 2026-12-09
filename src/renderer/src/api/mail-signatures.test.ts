import { afterEach, describe, expect, it, vi } from 'vitest'
import { ncSenderAddresses, saveNcSignature } from './mail-signatures'

const ocs = vi.fn()
vi.stubGlobal('window', { hubbub: { ocs } })
afterEach(() => ocs.mockReset())

describe("Nextcloud Mail's signatures", () => {
  it('lists every account address and alias with its signature', async () => {
    ocs.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 1,
          name: 'Alice',
          emailAddress: 'alice@example.test',
          signature: '<p>A</p>',
          aliases: [{ id: 7, name: null, alias: 'a2@example.test', signature: null }]
        }
      ]
    })
    expect(await ncSenderAddresses('s')).toEqual([
      { email: 'alice@example.test', name: 'Alice', account: 1, signature: '<p>A</p>' },
      { email: 'a2@example.test', name: 'Alice', account: 1, aliasId: 7, signature: '' }
    ])
    expect(ocs).toHaveBeenCalledWith({
      accountId: 's',
      method: 'GET',
      path: '/index.php/apps/mail/api/accounts'
    })
  })
  it('none without Nextcloud Mail', async () => {
    ocs.mockResolvedValue({ ok: false, status: 404, data: null })
    expect(await ncSenderAddresses('s')).toEqual([])
  })
  it("saves an account's signature, and an alias's at its own place; empty clears it", async () => {
    ocs.mockResolvedValue({ ok: true, data: null })
    await saveNcSignature('s', { email: 'a', name: '', account: 1, signature: '' }, 'Hi')
    await saveNcSignature('s', { email: 'b', name: '', account: 1, aliasId: 7, signature: '' }, '')
    expect(ocs.mock.calls.map((c) => [c[0].path, c[0].body])).toEqual([
      ['/index.php/apps/mail/api/accounts/1/signature', { signature: 'Hi' }],
      ['/index.php/apps/mail/api/accounts/1/aliases/7/signature', { signature: null }]
    ])
  })
  it('says why a save failed', async () => {
    ocs.mockResolvedValue({ ok: false, status: 403, data: { message: 'Not allowed' } })
    await expect(
      saveNcSignature('s', { email: 'a', name: '', account: 1, signature: '' }, 'x')
    ).rejects.toThrow('Not allowed')
  })
})
