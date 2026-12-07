import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'hubbub-offline-index-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

/** The module afresh, as after a restart: the index is read from the disk again */
const restart = async (): Promise<typeof import('./offline')> => {
  vi.resetModules()
  return import('./offline')
}
const index = (account: string): { v?: number; entries: Record<string, { key: string }> } =>
  JSON.parse(readFileSync(join(dir, 'offline', account, 'index.json'), 'utf8'))

beforeEach(() => rmSync(join(dir, 'offline'), { recursive: true, force: true }))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the offline index across versions', () => {
  it('is written with its version', async () => {
    const offline = await restart()
    offline.offlinePut('acc', 'notes', 'note/1', { title: 'One' })
    offline.offlineFlush()
    expect(index('acc').v).toBe(offline.OFFLINE_INDEX_VERSION)
  })

  it('reads an index from before there was a version, and what it lists', async () => {
    const first = await restart()
    first.offlinePut('acc', 'notes', 'note/1', { title: 'One' })
    first.offlinePut('acc', 'queue', 'change/1', { kind: 'note.put' })
    first.offlineFlush()
    // As Hubbub 0.12 wrote it
    const old = index('acc')
    delete old.v
    writeFileSync(join(dir, 'offline', 'acc', 'index.json'), JSON.stringify(old))

    const offline = await restart()
    expect(offline.offlineKeys('acc', 'notes')).toEqual(['note/1'])
    expect(offline.offlineKeys('acc', 'queue')).toEqual(['change/1'])
    expect(offline.offlineGet('acc', 'notes', 'note/1')).toEqual({ title: 'One' })
    offline.offlineFlush()
    expect(index('acc').v).toBe(offline.OFFLINE_INDEX_VERSION)
  })

  it('makes an index from a later Hubbub again from the files', async () => {
    const first = await restart()
    first.offlinePut('acc', 'tasks', 'task/1', { summary: 'Call Ben' })
    first.offlineFlush()
    writeFileSync(
      join(dir, 'offline', 'acc', 'index.json'),
      JSON.stringify({ v: 99, entries: { 'some-new-layout': { key: 'elsewhere' } } })
    )

    const offline = await restart()
    expect(offline.offlineKeys('acc', 'tasks')).toEqual(['task/1'])
    expect(offline.offlineUsage('acc')).toEqual({ tasks: { count: 1, bytes: expect.any(Number) } })
  })

  it('makes an index that isn’t one again from the files', async () => {
    const first = await restart()
    first.offlinePut('acc', 'calendar', 'cal/1', { events: [] })
    first.offlineFlush()
    for (const broken of ['{"entries":[]}', '{"entries":"x"}', '[]', '{cut']) {
      writeFileSync(join(dir, 'offline', 'acc', 'index.json'), broken)
      const offline = await restart()
      expect(offline.offlineKeys('acc', 'calendar')).toEqual(['cal/1'])
    }
  })

  it('reads entries written before, whatever else is in their file', async () => {
    const offline = await restart()
    offline.offlinePut('acc', 'notes', 'note/2', { title: 'Two' })
    offline.offlineFlush()
    const name = Object.keys(index('acc').entries)[0]
    const file = join(dir, 'offline', 'acc', name)
    writeFileSync(file, JSON.stringify({ key: 'note/2', value: { title: 'Two' }, later: 'field' }))
    expect(offline.offlineGet('acc', 'notes', 'note/2')).toEqual({ title: 'Two' })
  })
})
