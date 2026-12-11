import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OcsRequest } from '@shared/ipc'
import { mailboxChanged, resetMailSync, syncMailbox } from './mail-sync'

// Asking Nextcloud Mail to sync a mailbox: always with known ids (without them the server answers with
// the whole mailbox), not more often than needed, and with longer waits after failures.

const kept = new Map<string, string>()
const ocs = vi.fn<(req: OcsRequest) => Promise<unknown>>()
const ok = (data: unknown): unknown => ({ ok: true, status: 200, data, headers: {} })
const fail = (status: number, headers: Record<string, string> = {}): unknown => ({
  ok: false,
  status,
  data: null,
  headers,
  error: `HTTP ${status}`
})
const message = (databaseId: number, dateInt: number): unknown => ({ databaseId, dateInt })
const sent = (): OcsRequest[] => ocs.mock.calls.map((c) => c[0])
const syncs = (): OcsRequest[] => sent().filter((r) => r.method === 'POST')

let clock = 1_000_000
const now = (): number => clock

beforeEach(() => {
  kept.clear()
  ocs.mockReset()
  resetMailSync()
  clock = 1_000_000
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v)
  } as Storage
  globalThis.window = { hubbub: { ocs } } as unknown as Window & typeof globalThis
})

describe('syncMailbox', () => {
  it('learns the newest messages first, and sends them as known', async () => {
    ocs
      .mockResolvedValueOnce(ok([message(7, 300), message(6, 200)]))
      .mockResolvedValueOnce(ok({ newMessages: [], changedMessages: [], vanishedMessages: [] }))
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    expect(sent()[0]).toMatchObject({ method: 'GET', path: '/index.php/apps/mail/api/messages' })
    expect(sent()[0].query).toMatchObject({ mailboxId: 5, limit: 20 })
    expect(syncs()[0]).toMatchObject({ path: '/index.php/apps/mail/api/mailboxes/5/sync' })
    expect(syncs()[0].body).toEqual({ ids: [7, 6], init: false })
  })

  it('remembers what arrived and forgets what is gone, keeping the newest twenty', async () => {
    const many = Array.from({ length: 30 }, (_, i) => message(100 + i, 1000 + i))
    ocs
      .mockResolvedValueOnce(ok([message(7, 300), message(6, 200)]))
      .mockResolvedValueOnce(
        ok({ newMessages: [message(8, 400)], changedMessages: [], vanishedMessages: [6] })
      )
      .mockResolvedValueOnce(ok({ status: 'success', data: { newMessages: many, vanishedMessages: [] } }))
      .mockResolvedValueOnce(ok({}))
    await syncMailbox('acc', 5, {}, now)
    clock += 120_000
    await syncMailbox('acc', 5, {}, now)
    expect(syncs()[1].body).toEqual({ ids: [8, 7], init: false })
    clock += 120_000
    await syncMailbox('acc', 5, {}, now)
    const ids = (syncs()[2].body as { ids: number[] }).ids
    expect(ids).toHaveLength(20)
    expect(ids[0]).toBe(129)
    expect(ids).not.toContain(8)
    // Known across restarts: no first look needed
    expect(sent().filter((r) => r.method === 'GET')).toHaveLength(1)
  })

  it('doesn’t ask again for a mailbox synced a moment ago, or while one is under way', async () => {
    ocs.mockResolvedValueOnce(ok([message(7, 300)])).mockResolvedValue(ok({}))
    const [a, b] = await Promise.all([syncMailbox('acc', 5, {}, now), syncMailbox('acc', 5, {}, now)])
    expect(a).toEqual(b)
    expect(syncs()).toHaveLength(1)
    clock += 30_000
    expect(await syncMailbox('acc', 5, {}, now)).toMatchObject({ ok: true, skipped: 'recent' })
    clock += 60_000
    expect(await syncMailbox('acc', 5, { minGapMs: 5 * 60_000 }, now)).toMatchObject({ skipped: 'recent' })
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    // Another mailbox is its own
    await syncMailbox('acc', 6, {}, now)
    expect(syncs()).toHaveLength(3)
  })

  it('asks again at once for a mailbox Hubbub moved messages into, also while one was under way', async () => {
    ocs.mockResolvedValueOnce(ok([message(7, 300)])).mockResolvedValue(ok({}))
    await syncMailbox('acc', 5, {}, now)
    clock += 5_000
    mailboxChanged('acc', 5)
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    expect(syncs()).toHaveLength(2)
    // Moved in while a sync was running: that one may have missed them, so the next is sent too
    clock += 120_000
    const running = syncMailbox('acc', 5, {}, now)
    mailboxChanged('acc', 5)
    await running
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    expect(syncs()).toHaveLength(4)
    // And then a moment ago again
    expect(await syncMailbox('acc', 5, {}, now)).toMatchObject({ skipped: 'recent' })
    // A mailbox never synced has nothing to forget
    mailboxChanged('acc', 9)
  })

  it('waits longer and longer after failures, at least as long as the server asks', async () => {
    kept.set('hubbub.mailSyncKnown', JSON.stringify({ 'acc/5': [[7, 300]] }))
    ocs.mockResolvedValue(fail(503))
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: false, status: 503, error: 'HTTP 503' })
    clock += 119_000
    expect(await syncMailbox('acc', 5, {}, now)).toMatchObject({ skipped: 'waiting' })
    clock += 2_000
    await syncMailbox('acc', 5, {}, now)
    clock += 3 * 60_000
    expect(await syncMailbox('acc', 5, {}, now)).toMatchObject({ skipped: 'waiting' })
    clock += 61_000
    ocs.mockResolvedValueOnce(fail(429, { 'retry-after': '900' }))
    await syncMailbox('acc', 5, {}, now)
    expect(syncs()).toHaveLength(3)
    clock += 14 * 60_000
    expect(await syncMailbox('acc', 5, {}, now)).toMatchObject({ skipped: 'waiting' })
    clock += 61_000
    ocs.mockResolvedValueOnce(ok({}))
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    clock += 61_000
    ocs.mockResolvedValueOnce(fail(500))
    await syncMailbox('acc', 5, {}, now)
    clock += 121_000
    // The count started over: two minutes again
    expect(await syncMailbox('acc', 5, {}, now)).not.toHaveProperty('skipped')
  })

  it('has Mail copy a mailbox it hasn’t copied yet', async () => {
    ocs
      .mockResolvedValueOnce(fail(400))
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok([message(3, 50)]))
      .mockResolvedValueOnce(fail(428))
      .mockResolvedValueOnce(ok({}))
    expect(await syncMailbox('acc', 5, {}, now)).toEqual({ ok: true, status: 200 })
    expect(syncs().map((r) => r.body)).toEqual([{ init: true }, { ids: [3], init: false }, { init: true }])
  })

  it('always sends a copy that is asked for, and reports a failure in the server’s words', async () => {
    ocs.mockResolvedValueOnce(ok({})).mockResolvedValueOnce({
      ok: false,
      status: 403,
      data: { message: 'Not yours' },
      headers: {}
    })
    await syncMailbox('acc', 5, { init: true }, now)
    expect(await syncMailbox('acc', 5, { init: true }, now)).toEqual({
      ok: false,
      status: 403,
      error: 'Not yours'
    })
    expect(syncs().map((r) => r.body)).toEqual([{ init: true }, { init: true }])
    ocs.mockRejectedValueOnce(new Error('offline'))
    expect(await syncMailbox('acc', 6, { init: true }, now)).toEqual({
      ok: false,
      status: 0,
      error: 'offline'
    })
  })
})
