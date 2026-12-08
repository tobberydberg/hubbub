// @vitest-environment happy-dom
import * as Y from 'yjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OcsRequest, OcsResponse } from '@shared/ipc'
import { applyMarkdown, encode, initialState } from '@renderer/lib/collab/ydoc'
import type { PendingChange, ReplayOutcome } from '@renderer/lib/offline-queue'

// A note written in offline, sent when the connection is back, against a stand-in for Nextcloud Text's
// sessions (create, sync, push, save, close)

type Replayer = (accountId: string, change: PendingChange) => Promise<ReplayOutcome>
const replayers: Record<string, Replayer> = {}
let kept: unknown = null

vi.mock('@renderer/store/app', () => ({ showToast: () => undefined }))
vi.mock('@renderer/api/notes', () => ({ notes: () => ({}), titleOf: (text: string) => text }))
vi.mock('./offline', () => ({
  cacheGet: async () => kept,
  cachePut: async () => undefined,
  editQueue: async () => undefined,
  pendingFor: () => [],
  queueChange: async () => undefined,
  registerReplay: (part: string, fn: Replayer) => {
    replayers[part] = fn
  },
  serverReachable: () => true
}))

interface Call {
  path: string
  body: Record<string, unknown>
}
const calls: Call[] = []
/** What the stand-in answers a push with */
let pushStatus = 200
/** No one has had the note open in Text yet: no document, only the file's text */
let firstOpen = false

const BASE = 'Hello\n'
const base = initialState(BASE)

const answer = (data: Record<string, unknown>, status = 200): OcsResponse<Record<string, unknown>> => ({
  ok: status >= 200 && status < 300,
  status,
  data: status >= 200 && status < 300 ? data : null,
  headers: {},
  ...(status >= 300 ? { error: `HTTP ${status}` } : {})
})

async function text(req: OcsRequest): Promise<OcsResponse<Record<string, unknown>>> {
  const path = req.path.replace('/index.php/apps/text', '')
  calls.push({ path, body: (req.body ?? {}) as Record<string, unknown> })
  if (path.endsWith('/create'))
    return answer({
      document: { id: 7, baseVersionEtag: 'v1', lastSavedVersion: 0 },
      session: { id: 1, token: 't', color: '#336699' },
      readOnly: false,
      content: firstOpen ? '* milk\n* bread\n\nSome *emphasis* here.\n' : BASE,
      documentState: firstOpen ? null : encode(base)
    })
  if (path.endsWith('/sync')) return answer({ steps: [], sessions: [] })
  if (path.endsWith('/push')) return answer({ steps: [] }, pushStatus)
  if (path.endsWith('/save')) return answer({ document: { lastSavedVersion: 0 } })
  return answer({})
}

Object.assign(window, { hubbub: { ocs: text } })

const { TextSession, pushRetryWait } = await import('./text-session')

/** The note's document as kept on this computer, with a line written offline that the server doesn't have */
function keptWithOfflineLine(): unknown {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, base)
  applyMarkdown(doc, `${BASE}\nWritten offline\n`, 'local')
  return {
    documentId: '7',
    baseVersionEtag: 'v1',
    state: encode(Y.encodeStateAsUpdate(doc)),
    markdown: BASE,
    changed: true
  }
}

const change = { data: { fileId: 5 } } as PendingChange
const of = (end: string): Call[] => calls.filter((c) => c.path.endsWith(end))

beforeEach(() => {
  calls.length = 0
  pushStatus = 200
  firstOpen = false
  kept = keptWithOfflineLine()
})

describe('a note only opened, nothing written', () => {
  afterEach(() => vi.useRealTimers())

  for (const first of [true, false])
    it(`isn’t saved, so its file isn’t touched (${first ? 'its first document made here' : 'a document there'})`, async () => {
      vi.useFakeTimers()
      firstOpen = first
      kept = null
      const session = new TextSession('acc', 5, { headless: true })
      await session.start()
      await vi.advanceTimersByTimeAsync(30_000)
      expect(session.view.status).toBe('live')
      // The first document goes to the others, as Text's own editor sends it
      if (first) expect(of('/push').some((c) => (c.body.steps as unknown[]).length > 0)).toBe(true)
      expect(session.view.saved).toBe(true)
      await session.close()
      expect(of('/save')).toEqual([])
    })
})

describe('what was written offline in a note that isn’t open any more', () => {
  it('is sent to the others and saved in the note’s file (K7)', async () => {
    expect(await replayers.text('acc', change)).toBe('done')
    const pushed = of('/push').filter((c) => (c.body.steps as unknown[]).length > 0)
    expect(pushed).toHaveLength(1)
    const saves = of('/save')
    expect(saves).toHaveLength(1)
    expect(String(saves[0].body.autosaveContent)).toContain('Written offline')
    expect(String(saves[0].body.autosaveContent)).toContain('Hello')
    expect(of('/close')).toHaveLength(1)
  })

  it('stays with the changes waiting when the server doesn’t take it for now', async () => {
    pushStatus = 500
    await expect(replayers.text('acc', change)).rejects.toMatchObject({ name: 'RetryLater' })
  })
})

describe('sending again after the server answered with an error (K8)', () => {
  afterEach(() => vi.useRealTimers())

  it('waits longer each time, up to half a minute', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(pushRetryWait)).toEqual([
      1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000
    ])
  })

  it('doesn’t ask the server five times a second while it keeps failing, and is quick again once it’s back', async () => {
    vi.useFakeTimers()
    pushStatus = 500
    const session = new TextSession('acc', 5, { headless: true })
    await session.start()
    await vi.advanceTimersByTimeAsync(10_000)
    // At once, then after 1, 2 and 4 seconds (it was every 200 ms: about fifty times)
    expect(of('/push').length).toBeGreaterThanOrEqual(3)
    expect(of('/push').length).toBeLessThanOrEqual(5)
    expect(session.view.sent).toBe(false)
    pushStatus = 200
    await vi.advanceTimersByTimeAsync(8000)
    expect(session.view.sent).toBe(true)
    await session.close()
  })
})
