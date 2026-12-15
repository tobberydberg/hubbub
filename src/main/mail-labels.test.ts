import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { channel: string; p: unknown }[] = []
vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [
      {
        isDestroyed: () => false,
        webContents: { send: (channel: string, p: unknown) => sent.push({ channel, p }) }
      }
    ]
  }
}))
vi.mock('./accounts', () => ({ getCredentials: () => ({}) }))
vi.mock('./http', () => ({ accountSession: () => ({}), authHeaders: () => ({}), buildUrl: () => '' }))

/** A stand-in mail server: folders with messages and their flags, and a METADATA entry */
interface Box {
  flags: string[]
  listsKeywords: boolean
  messages: { uid: number; flags: Set<string> }[]
}
const server = {
  boxes: new Map<string, Box>(),
  metadata: null as string | null,
  caps: new Set<string>(),
  commands: [] as string[]
}
let current: Box | null = null

const client = {
  get capabilities() {
    return server.caps
  },
  get mailbox() {
    if (!current) return null
    const keywords = new Set(current.messages.flatMap((m) => [...m.flags]))
    return {
      exists: current.messages.length,
      flags: new Set(current.listsKeywords ? [...current.flags, ...keywords] : current.flags)
    }
  },
  async search(q: { keyword: string; seen?: boolean }) {
    return current!.messages
      .filter((m) => m.flags.has(q.keyword) && (q.seen === undefined || m.flags.has('\\Seen') === q.seen))
      .map((m) => m.uid)
  },
  async *fetch() {
    for (const m of current!.messages) yield { uid: m.uid, flags: m.flags }
  },
  async messageFlagsAdd(set: string, flags: string[]) {
    server.commands.push(`+${set} ${flags.join(' ')}`)
    const uids = set.split(',').map(Number)
    for (const m of current!.messages) if (uids.includes(m.uid)) for (const f of flags) m.flags.add(f)
  },
  async messageFlagsRemove(set: string, flags: string[]) {
    server.commands.push(`-${set} ${flags.join(' ')}`)
    const uids = set.split(',').map(Number)
    for (const m of current!.messages) if (uids.includes(m.uid)) for (const f of flags) m.flags.delete(f)
  },
  async getQuota() {
    return { path: 'INBOX', storage: { usage: 4_300, limit: 5_000 } }
  },
  async exec(
    command: string,
    attributes: unknown[],
    options?: { untagged?: Record<string, (u: { attributes?: unknown }) => Promise<void>> }
  ) {
    server.commands.push(command)
    if (command === 'GETMETADATA')
      await options?.untagged?.METADATA({
        attributes: [
          { type: 'STRING', value: '' },
          [
            { type: 'ATOM', value: '/private/vendor/hubbub/labels' },
            server.metadata === null ? null : { type: 'LITERAL', value: Buffer.from(server.metadata) }
          ]
        ]
      })
    if (command === 'SETMETADATA') {
      const value = ((attributes[1] as unknown[])[1] as { value: Buffer | string }).value
      server.metadata = value === 'NIL' ? null : value.toString()
    }
    return { next: () => undefined }
  }
}

vi.mock('./mail-imap', () => ({
  imapFolders: async () =>
    [...server.boxes.keys()].map((path) => ({
      path,
      selectable: true,
      ...(path.startsWith('Shared') ? { shared: true } : {})
    })),
  run: async (_a: string, fn: (c: typeof client) => Promise<unknown>) => fn(client),
  inFolder: async (_a: string, path: string, fn: (c: typeof client) => Promise<unknown>) => {
    current = server.boxes.get(path) ?? null
    try {
      return await fn(client)
    } finally {
      current = null
    }
  }
}))

const {
  changedColors,
  imapLabelCount,
  imapLabelRead,
  imapLabels,
  imapQuota,
  imapRelabel,
  imapSetLabelColors,
  initialState,
  metadataValue,
  parseLabelColors,
  tagsOfPage
} = await import('./mail-labels')

const box = (listsKeywords: boolean, messages: [number, string[]][]): Box => ({
  flags: ['\\Seen', '\\Flagged'],
  listsKeywords,
  messages: messages.map(([uid, flags]) => ({ uid, flags: new Set(flags) }))
})

beforeEach(() => {
  server.boxes.clear()
  server.metadata = null
  server.caps = new Set(['IMAP4rev1'])
  server.commands = []
  sent.length = 0
})

describe('the colours kept on the server', () => {
  it('reads the JSON kept, leaving out what isn’t a colour', () => {
    expect(parseLabelColors('{"v":1,"colors":{"Project_X":"#2D72C4","bad":"red","n":5}}')).toEqual({
      Project_X: '#2d72c4'
    })
    expect(parseLabelColors(Buffer.from('{"colors":{"$label1":"#d64545"}}'))).toEqual({ $label1: '#d64545' })
  })

  it('is none for nothing, NIL or broken JSON', () => {
    expect(parseLabelColors(null)).toEqual({})
    expect(parseLabelColors('')).toEqual({})
    expect(parseLabelColors('{not json')).toEqual({})
    expect(parseLabelColors('[1,2]')).toEqual({})
  })

  it('changes some and takes some away', () => {
    expect(
      changedColors({ a: '#111111', b: '#222222' }, { set: { c: '#333333', d: 'nope' }, remove: ['a'] })
    ).toEqual({
      b: '#222222',
      c: '#333333'
    })
  })

  it('finds the value in a METADATA answer', () => {
    expect(metadataValue([{ value: '' }, [{ value: '/x' }, { value: 'v' }]])).toBe('v')
    expect(metadataValue([{ value: '' }, [{ value: '/x' }, null]])).toBeNull()
    expect(metadataValue(null)).toBeNull()
  })
})

describe('imapLabels', () => {
  it('counts the labels in every folder of yours, as the server lists them', async () => {
    server.boxes.set(
      'INBOX',
      box(true, [
        [1, ['$label1', '\\Seen']],
        [2, ['Project_X']],
        [3, ['$label1']]
      ])
    )
    server.boxes.set('Archive', box(true, [[7, ['Project_X', '$Forwarded']]]))
    server.boxes.set('Shared/Team', box(true, [[9, ['Theirs']]]))
    const scan = await imapLabels('a')
    expect(scan.labels).toEqual([
      { keyword: '$label1', count: 2 },
      { keyword: 'Project_X', count: 2 }
    ])
    expect(scan.colors).toBeNull()
  })

  it('reads the flags of messages when the server doesn’t list them', async () => {
    server.boxes.set(
      'INBOX',
      box(false, [
        [1, ['Invoice']],
        [2, []]
      ])
    )
    expect((await imapLabels('a')).labels).toEqual([{ keyword: 'Invoice', count: 1 }])
  })

  it('leaves out a keyword the server lists that no message has any more', async () => {
    const inbox = box(true, [[1, []]])
    inbox.flags.push('Gone')
    server.boxes.set('INBOX', inbox)
    expect((await imapLabels('a')).labels).toEqual([])
  })

  it('reads the colours when the server has METADATA', async () => {
    server.caps.add('METADATA')
    server.metadata = '{"v":1,"colors":{"Project_X":"#2d72c4"}}'
    expect((await imapLabels('a')).colors).toEqual({ Project_X: '#2d72c4' })
  })
})

describe('imapSetLabelColors', () => {
  it('keeps them on a server with METADATA, with those kept before', async () => {
    server.caps.add('METADATA')
    server.metadata = '{"v":1,"colors":{"a":"#111111"}}'
    expect(await imapSetLabelColors('a', { set: { b: '#222222' } })).toBe(true)
    expect(JSON.parse(server.metadata!)).toEqual({ v: 1, colors: { a: '#111111', b: '#222222' } })
    expect(await imapSetLabelColors('a', { remove: ['a', 'b'] })).toBe(true)
    expect(server.metadata).toBeNull()
  })

  it('doesn’t write when nothing changes', async () => {
    server.caps.add('METADATA-SERVER')
    server.metadata = '{"v":1,"colors":{"a":"#111111"}}'
    await imapSetLabelColors('a', { set: { a: '#111111' } })
    expect(server.commands).toEqual(['GETMETADATA'])
  })

  it('says so when the server can’t keep them', async () => {
    expect(await imapSetLabelColors('a', { set: { a: '#111111' } })).toBe(false)
    expect(server.commands).toEqual([])
  })
})

describe('renaming and taking away', () => {
  it('re-flags every message with the label, in turns, telling how far it is', async () => {
    const many: [number, string[]][] = Array.from({ length: 450 }, (_, i) => [i + 1, ['Old']])
    server.boxes.set('INBOX', box(true, many))
    server.boxes.set('Archive', box(true, [[1, ['Old', 'Keep']]]))
    expect(await imapRelabel('a', 'Old', 'New', 'job1')).toBe(451)
    const inbox = server.boxes.get('INBOX')!.messages
    expect(inbox.every((m) => m.flags.has('New') && !m.flags.has('Old'))).toBe(true)
    expect([...server.boxes.get('Archive')!.messages[0].flags]).toEqual(['Keep', 'New'])
    const progress = sent.filter((s) => s.channel === 'mail:labelProgress').map((s) => s.p)
    expect(progress[0]).toEqual({ job: 'job1', done: 0, total: 451 })
    expect(progress.at(-1)).toEqual({ job: 'job1', done: 451, total: 451 })
    // 200 at a time
    expect(server.commands.filter((c) => c.startsWith('+'))).toHaveLength(4)
  })

  it('takes a label away', async () => {
    server.boxes.set(
      'INBOX',
      box(true, [
        [1, ['Old', 'Other']],
        [2, ['Other']]
      ])
    )
    expect(await imapLabelCount('a', 'Old')).toBe(1)
    expect(await imapRelabel('a', 'Old', null, 'job2')).toBe(1)
    expect(server.commands.some((c) => c.startsWith('+'))).toBe(false)
    expect(await imapLabelCount('a', 'Old')).toBe(0)
  })

  it('marks the unread ones read', async () => {
    server.boxes.set(
      'INBOX',
      box(true, [
        [1, ['L']],
        [2, ['L', '\\Seen']],
        [3, []]
      ])
    )
    expect(await imapLabelRead('a', 'L')).toBe(1)
    expect(server.boxes.get('INBOX')!.messages[0].flags.has('\\Seen')).toBe(true)
  })
})

describe('imapQuota', () => {
  it('is the inbox’s storage quota', async () => {
    expect(await imapQuota('a')).toEqual({ used: 4_300, limit: 5_000 })
  })
})

describe('Nextcloud Mail’s tags from its page', () => {
  const page = (tags: unknown): string =>
    `<html><input type="hidden" id="initial-state-mail-tags" value="${Buffer.from(JSON.stringify(tags)).toString('base64')}"></html>`

  it('reads them', () => {
    expect(
      tagsOfPage(
        page([
          { id: 1, imapLabel: '$label1', displayName: 'Important', color: '#FF7A66', isDefaultTag: true },
          { id: 7, imapLabel: '$project', displayName: 'Project' },
          { id: 'x', imapLabel: 'bad' }
        ])
      )
    ).toEqual([
      { id: 1, imapLabel: '$label1', displayName: 'Important', color: '#FF7A66' },
      { id: 7, imapLabel: '$project', displayName: 'Project' }
    ])
  })

  it('is null without them', () => {
    expect(tagsOfPage('<html></html>')).toBeNull()
    expect(initialState('<input id="initial-state-mail-tags" value="!!!">', 'mail', 'tags')).toBeUndefined()
  })
})
