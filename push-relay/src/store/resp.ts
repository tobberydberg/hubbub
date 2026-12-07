// A minimal Redis/Valkey client (RESP2): one connection, pipelined commands, AUTH/SELECT on connect,
// optional TLS, a timeout per command and reconnecting on demand. The relay needs a handful of hash
// commands, so this keeps a client library (and its dependencies) out of the image.

import net from 'node:net'
import tls from 'node:tls'

export type RespValue = string | number | null | RespValue[]

export class RespError extends Error {}

export interface RespOptions {
  url: string
  /** Overrides the password in the URL (e.g. read from a mounted secret file) */
  password?: string
  connectTimeoutMs?: number
  commandTimeoutMs?: number
  /** For rediss:// — a CA bundle (PEM) to trust instead of the system's */
  ca?: string
}

interface Pending {
  resolve: (v: RespValue) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

/** Parses one RESP2 value from `buf` at `pos`; returns null if the buffer doesn't hold a whole value yet. */
export function parseResp(buf: Buffer, pos: number): { value: RespValue | RespError; next: number } | null {
  const lineEnd = buf.indexOf('\r\n', pos)
  if (lineEnd === -1) return null
  const type = String.fromCharCode(buf[pos] ?? 0)
  const line = buf.toString('utf8', pos + 1, lineEnd)
  const after = lineEnd + 2
  switch (type) {
    case '+':
      return { value: line, next: after }
    case '-':
      return { value: new RespError(line), next: after }
    case ':':
      return { value: Number(line), next: after }
    case '$': {
      const len = Number(line)
      if (len < 0) return { value: null, next: after }
      if (buf.length < after + len + 2) return null
      return { value: buf.toString('utf8', after, after + len), next: after + len + 2 }
    }
    case '*': {
      const count = Number(line)
      if (count < 0) return { value: null, next: after }
      const items: RespValue[] = []
      let error: RespError | null = null
      let next = after
      for (let i = 0; i < count; i++) {
        const item = parseResp(buf, next)
        if (!item) return null
        if (item.value instanceof RespError) error ??= item.value
        else items.push(item.value)
        next = item.next
      }
      return { value: error ?? items, next }
    }
    default:
      throw new RespError(`unexpected reply type ${JSON.stringify(type)}`)
  }
}

export function encodeCommand(args: Array<string | number>): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`)]
  for (const a of args) {
    const b = Buffer.from(String(a), 'utf8')
    parts.push(Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n'))
  }
  return Buffer.concat(parts)
}

export class RespClient {
  private socket: net.Socket | null = null
  private connecting: Promise<net.Socket> | null = null
  private readonly pending: Pending[] = []
  private buffer: Buffer = Buffer.alloc(0)
  private closed = false
  private lastFailure = 0
  private readonly url: URL
  private readonly options: RespOptions

  constructor(options: RespOptions) {
    this.options = options
    this.url = new URL(options.url)
    if (this.url.protocol !== 'redis:' && this.url.protocol !== 'rediss:') {
      throw new Error('REDIS_URL must start with redis:// or rediss://')
    }
  }

  async command(...args: Array<string | number>): Promise<RespValue> {
    const socket = await this.connection()
    return this.send(socket, args)
  }

  private send(socket: net.Socket, args: Array<string | number>): Promise<RespValue> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Replies come in order, so one lost reply makes the connection unusable
        socket.destroy(new Error(`redis command timed out: ${String(args[0])}`))
      }, this.options.commandTimeoutMs ?? 2000)
      this.pending.push({ resolve, reject, timer })
      socket.write(encodeCommand(args))
    })
  }

  private connection(): Promise<net.Socket> {
    if (this.closed) return Promise.reject(new Error('redis client is closed'))
    if (this.socket) return Promise.resolve(this.socket)
    if (this.connecting) return this.connecting
    // Don't hammer a store that is down: fail fast for a second after a failed attempt
    if (Date.now() - this.lastFailure < 1000) return Promise.reject(new Error('redis is unavailable'))
    this.connecting = this.open().finally(() => {
      this.connecting = null
    })
    return this.connecting
  }

  private open(): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const port = Number(this.url.port || 6379)
      const host = this.url.hostname.replace(/^\[|\]$/g, '')
      const socket =
        this.url.protocol === 'rediss:'
          ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host, ca: this.options.ca })
          : net.connect({ host, port })
      socket.setNoDelay(true)
      socket.setKeepAlive(true, 30_000)
      const connectTimer = setTimeout(
        () => socket.destroy(new Error('redis connect timed out')),
        this.options.connectTimeoutMs ?? 3000
      )
      const fail = (err: Error) => {
        clearTimeout(connectTimer)
        this.lastFailure = Date.now()
        reject(err)
      }
      socket.once('error', fail)
      socket.on('data', (chunk: Buffer) => this.onData(socket, chunk))
      socket.on('close', () => this.onClose(socket))
      socket.once(this.url.protocol === 'rediss:' ? 'secureConnect' : 'connect', async () => {
        clearTimeout(connectTimer)
        try {
          const user = decodeURIComponent(this.url.username)
          const password = this.options.password ?? decodeURIComponent(this.url.password)
          if (password) await this.send(socket, user ? ['AUTH', user, password] : ['AUTH', password])
          const db = Number(this.url.pathname.slice(1) || 0)
          if (db) await this.send(socket, ['SELECT', db])
          socket.off('error', fail)
          socket.on('error', () => {}) // 'close' follows and cleans up
          this.socket = socket
          resolve(socket)
        } catch (err) {
          socket.destroy()
          fail(err as Error)
        }
      })
    })
  }

  private onData(socket: net.Socket, chunk: Buffer): void {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk
    let pos = 0
    try {
      for (;;) {
        const parsed = parseResp(this.buffer, pos)
        if (!parsed) break
        pos = parsed.next
        const p = this.pending.shift()
        if (!p) continue
        clearTimeout(p.timer)
        if (parsed.value instanceof RespError) p.reject(parsed.value)
        else p.resolve(parsed.value)
      }
    } catch (err) {
      socket.destroy(err as Error)
      return
    }
    this.buffer = pos >= this.buffer.length ? Buffer.alloc(0) : this.buffer.subarray(pos)
  }

  private onClose(socket: net.Socket): void {
    if (this.socket === socket) this.socket = null
    this.buffer = Buffer.alloc(0)
    for (const p of this.pending.splice(0)) {
      clearTimeout(p.timer)
      p.reject(new Error('redis connection closed'))
    }
  }

  async close(): Promise<void> {
    this.closed = true
    const s = this.socket
    if (!s) return
    await new Promise<void>((resolve) => {
      s.once('close', () => resolve())
      s.end(encodeCommand(['QUIT']))
      setTimeout(() => s.destroy(), 500).unref()
    })
  }
}
