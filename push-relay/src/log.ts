// Structured JSON logs, one object per line on stdout.
//
// Push tokens, encrypted subjects, signatures and keys are never passed to the logger: callers log
// `deviceRef()` (a short one-way reference) instead of a device identifier, and nothing else that
// identifies a device or a person.

import { createHash } from 'node:crypto'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void
  info(msg: string, fields?: Record<string, unknown>): void
  warn(msg: string, fields?: Record<string, unknown>): void
  error(msg: string, fields?: Record<string, unknown>): void
  child(fields: Record<string, unknown>): Logger
}

export type LogSink = (line: string) => void

export function createLogger(
  level: LogLevel = 'info',
  sink: LogSink = (line) => process.stdout.write(line + '\n'),
  base: Record<string, unknown> = {}
): Logger {
  const min = ORDER[level]
  const write = (lvl: LogLevel, msg: string, fields?: Record<string, unknown>): void => {
    if (ORDER[lvl] < min) return
    const entry: Record<string, unknown> = { time: new Date().toISOString(), level: lvl, msg, ...base }
    if (fields) {
      for (const [k, v] of Object.entries(fields)) entry[k] = v instanceof Error ? errorFields(v) : v
    }
    sink(JSON.stringify(entry))
  }
  return {
    debug: (m, f) => write('debug', m, f),
    info: (m, f) => write('info', m, f),
    warn: (m, f) => write('warn', m, f),
    error: (m, f) => write('error', m, f),
    child: (fields) => createLogger(level, sink, { ...base, ...fields })
  }
}

function errorFields(err: Error): Record<string, unknown> {
  const code = (err as NodeJS.ErrnoException).code
  return { name: err.name, message: err.message, ...(code ? { code } : {}) }
}

/** A short, one-way reference to a device identifier, so log lines about one device can be correlated. */
export function deviceRef(deviceIdentifier: string): string {
  return createHash('sha256').update('hubbub-relay-log:').update(deviceIdentifier).digest('hex').slice(0, 12)
}

export const silentLogger: Logger = createLogger('error', () => {})
