import type { MailFolder, MailSummary } from '@shared/mail'
import type { DraftRef, MailBackend, MailBackendKind, Sending } from '@renderer/api/mail'

// For tests only: what the main process keeps on this computer for the renderer (window.hubbub.offline),
// faked in memory. What's written is copied, as it is going over IPC, and the same "disk" can be handed to
// a fresh copy of the modules to play a restart. And a mail server (or Nextcloud Mail) to send changes to.

export type Disk = Map<string, unknown>

const slot = (accountId: string, bucket: string, key: string): string => `${accountId}|${bucket}|${key}`

export interface FakeOffline {
  disk: Disk
  /** Writing fails (the disk is full) */
  full: boolean
  get: <T>(accountId: string, bucket: string, key: string) => Promise<T | null>
  put: (accountId: string, bucket: string, key: string, value: unknown, date?: number) => Promise<boolean>
  remove: (accountId: string, bucket: string, key: string) => Promise<void>
  keys: (accountId: string, bucket: string) => Promise<string[]>
  prune: () => Promise<number>
  limits: () => Promise<void>
  clearKinds: (accountId: string, buckets: string[]) => Promise<void>
  find: () => Promise<Record<string, string[]>>
  usage: () => Promise<Record<string, unknown>>
  /** What's kept in a slot, as it was written */
  peek: (accountId: string, bucket: string, key: string) => unknown
}

export function fakeOffline(disk: Disk = new Map()): FakeOffline {
  const store: FakeOffline = {
    disk,
    full: false,
    get: async <T>(a: string, b: string, k: string) =>
      disk.has(slot(a, b, k)) ? (structuredClone(disk.get(slot(a, b, k))) as T) : null,
    put: async (a, b, k, value) => {
      if (store.full) return false
      disk.set(slot(a, b, k), structuredClone(value))
      return true
    },
    remove: async (a, b, k) => void disk.delete(slot(a, b, k)),
    keys: async (a, b) =>
      [...disk.keys()].filter((x) => x.startsWith(`${a}|${b}|`)).map((x) => x.slice(`${a}|${b}|`.length)),
    prune: async () => 0,
    limits: async () => undefined,
    clearKinds: async (a, buckets) => {
      for (const b of buckets)
        for (const x of [...disk.keys()]) if (x.startsWith(`${a}|${b}|`)) disk.delete(x)
    },
    find: async () => ({}),
    usage: async () => ({}),
    peek: (a, b, k) => disk.get(slot(a, b, k))
  }
  return store
}

/** A promise to settle by hand */
export function deferred<T = void>(): {
  promise: Promise<T>
  resolve: (v: T) => void
  reject: (e: unknown) => void
} {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** localStorage in memory (the renderer's, which tests in Node don't have) */
export function memoryStorage(kept = new Map<string, string>()): Storage {
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, String(v)),
    removeItem: (k: string) => void kept.delete(k),
    clear: () => kept.clear(),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size
    }
  }
}

export const MAIL_ACCOUNT = '1'
export const ME = { id: 'account', name: 'Me', email: 'me@example.test' }

export const folder = (id: string, role?: MailFolder['role']): MailFolder => ({
  id,
  account: MAIL_ACCOUNT,
  path: id,
  delimiter: '/',
  ...(role ? { role } : {}),
  unread: 0,
  selectable: true
})

export const message = (id: string, folderId = 'INBOX', more: Partial<MailSummary> = {}): MailSummary => ({
  id,
  folder: folderId,
  account: MAIL_ACCOUNT,
  messageId: `<${id}@example.test>`,
  subject: `Message ${id}`,
  from: [{ email: 'anna@example.test' }],
  to: [{ email: ME.email }],
  cc: [],
  date: Number(id) || 1,
  seen: false,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: [],
  ...more
})

/** A mail backend that notes what it's asked to do; `fail` makes the next calls of a kind fail */
export interface FakeMail extends MailBackend {
  calls: string[]
  /** The messages on the server, by folder: Message-ID → number (UID) */
  server: Map<string, Map<string, string>>
  fail: Partial<Record<string, (args: unknown[]) => unknown>>
}

export function fakeMail(kind: MailBackendKind): FakeMail {
  const calls: string[] = []
  const server = new Map<string, Map<string, string>>()
  const ids = (ms: MailSummary[]): string => ms.map((m) => `${m.folder}/${m.id}`).join(',')
  let drafts = 0
  const b = {
    kind,
    calls,
    server,
    fail: {} as FakeMail['fail'],
    sends: { pgp: kind === 'imap', smime: true }
  } as FakeMail
  /** Notes the call, and fails it when asked to */
  const step =
    <A extends unknown[], R>(name: string, said: (...a: A) => string, fn: (...a: A) => R | Promise<R>) =>
    async (...a: A): Promise<R> => {
      calls.push(said(...a))
      const fail = b.fail[name]
      if (fail) await fail(a)
      return fn(...a)
    }
  Object.assign(b, {
    accounts: step(
      'accounts',
      () => 'accounts',
      () => [{ id: MAIL_ACCOUNT, email: ME.email, name: ME.name, identities: [ME] }]
    ),
    folders: step(
      'folders',
      () => 'folders',
      () => [folder('INBOX', 'inbox'), folder('Sent', 'sent')]
    ),
    refresh: step(
      'refresh',
      (f: MailFolder) => `refresh ${f.id}`,
      () => undefined
    ),
    list: step(
      'list',
      (f: MailFolder, cursor?: string) => `list ${f.id}${cursor ? ` ${cursor}` : ''}`,
      () => ({ messages: [] as MailSummary[] })
    ),
    find: step(
      'find',
      (f: MailFolder, mids: string[]) => `find ${f.id} ${mids.join(',')}`,
      (f: MailFolder, mids: string[]) =>
        mids
          .filter((mid) => server.get(f.id)?.has(mid))
          .map((mid) => message(server.get(f.id)!.get(mid)!, f.id, { messageId: mid }))
    ),
    setFlags: step(
      'setFlags',
      (ms: MailSummary[], change: object) => `flags ${ids(ms)} ${JSON.stringify(change)}`,
      () => undefined
    ),
    setLabel: step(
      'setLabel',
      () => 'label',
      () => undefined
    ),
    move: step(
      'move',
      (ms: MailSummary[], to: MailFolder) => `move ${ids(ms)} to ${to.id}`,
      () => undefined
    ),
    remove: step(
      'remove',
      (ms: MailSummary[]) => `remove ${ids(ms)}`,
      () => undefined
    ),
    send: step(
      'send',
      (m: Sending) => `send ${m.subject}`,
      () => undefined
    ),
    schedule: step(
      'schedule',
      (m: Sending, at: number) => `schedule ${m.subject} ${at}`,
      () => undefined
    ),
    saveDraft: step(
      'saveDraft',
      (m: Sending, previous?: DraftRef) =>
        `saveDraft ${m.subject}${previous ? ` over ${JSON.stringify(previous)}` : ''}`,
      (_m: Sending, previous?: DraftRef): DraftRef =>
        previous ??
        (kind === 'imap' ? { kind, folder: 'Drafts', uid: ++drafts } : { kind: 'nextcloud', id: ++drafts })
    ),
    deleteDraft: step(
      'deleteDraft',
      (ref: DraftRef) => `deleteDraft ${JSON.stringify(ref)}`,
      () => undefined
    ),
    ensureRole: step(
      'ensureRole',
      (_a: string, role: string) => `ensureRole ${role}`,
      (_a: string, role: string) => folder(role, role as never)
    ),
    securityStatus: async () => ({ sign: { pgp: true, smime: true }, recipients: [] })
  })
  return b
}

export type DavReq = {
  method: string
  href: string
  body?: string
  etag?: string | null
  destination?: string
  noReply?: boolean
}
export type DavRes = { status: number; body: string; etag: string | null; retryAfter?: number }

/** Nextcloud's CalDAV, one object (event or task) at a time: ETags checked as the server does */
export class FakeDav {
  objects = new Map<string, { ics: string; etag: string }>()
  calls: string[] = []
  /** Answers instead of the server (a fault), or undefined for the usual answer */
  fault: (req: DavReq) => DavRes | Error | Promise<never> | undefined = () => undefined
  private n = 0

  put(href: string, ics: string): string {
    const etag = `"e${++this.n}"`
    this.objects.set(href, { ics, etag })
    return etag
  }

  async handle(req: DavReq): Promise<DavRes> {
    this.calls.push(`${req.method} ${req.href.split('/').pop()}${req.etag ? ` ${req.etag}` : ''}`)
    const fault = this.fault(req)
    if (fault instanceof Error) throw fault
    if (fault) return fault
    const now = this.objects.get(req.href)
    const answer = (status: number, etag: string | null = null, body = ''): DavRes => ({ status, body, etag })
    if (req.method === 'GET') return now ? answer(200, now.etag, now.ics) : answer(404)
    if (req.method === 'PUT') {
      // If-Match the ETag given, else If-None-Match: *
      if (req.etag ? now?.etag !== req.etag : now) return answer(412)
      return answer(now ? 204 : 201, this.put(req.href, req.body ?? ''))
    }
    if (!now) return answer(404)
    if (req.etag && req.etag !== now.etag) return answer(412)
    this.objects.delete(req.href)
    if (req.method === 'MOVE') {
      const to = `${(req.destination ?? '').replace(/\/?$/, '/')}${req.href.split('/').pop()}`
      this.objects.set(to, now)
      return answer(201, now.etag)
    }
    return answer(204)
  }
}
