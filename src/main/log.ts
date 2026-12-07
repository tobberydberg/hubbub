import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, redact } from './log-redact'

// Hubbub's log: what went wrong, kept in a few small files in the user's own folder (userData/logs), so
// there is something to look at, and to send along, after "it just went blank". Everything the main process
// prints with console.log/warn/error goes in, what the window reports over one channel (errors nobody
// caught, a part of the window that failed), and crashes of either. Nothing leaves the computer unless the
// user exports it (Settings → About).
//
// Every line goes through redact() first (see log-redact.ts): no passwords, tokens, sign-in headers,
// cookies or keys, and no message or mail text.

export type LogLevel = 'info' | 'warn' | 'error'

/** hubbub.log and hubbub.1.log … hubbub.4.log, the oldest dropped: at most 5 MB */
const FILES = 5
const MAX_SIZE = 1024 * 1024
/** One entry is cut at this length (a stack is a few hundred characters) */
const MAX_ENTRY = 8000

let dir: string | null = null
let size = 0
let writing = false

export const logDir = (): string => dir ?? join(app.getPath('userData'), 'logs')
const file = (n = 0): string => join(logDir(), n ? `hubbub.${n}.log` : 'hubbub.log')

function rotate(): void {
  rmSync(file(FILES - 1), { force: true })
  for (let n = FILES - 2; n >= 0; n--) if (existsSync(file(n))) renameSync(file(n), file(n + 1))
  size = 0
}

/** One entry as it is written: when, how bad, from where, and what (made safe) */
export function formatEntry(level: LogLevel, source: string, parts: unknown[], now = new Date()): string {
  let text = redact(describe(parts))
  if (text.length > MAX_ENTRY) text = `${text.slice(0, MAX_ENTRY)}… (${text.length} characters)`
  // What follows a line break is set in, so each entry starts with its time
  return `${now.toISOString()} ${level.toUpperCase().padEnd(5)} [${source}] ${text.replace(/\r?\n/g, '\n    ')}\n`
}

/** Writes an entry to the log; never fails, and never logs its own failures */
export function log(level: LogLevel, source: string, ...parts: unknown[]): void {
  if (!dir || writing) return
  writing = true
  try {
    const entry = formatEntry(level, source, parts)
    const bytes = Buffer.byteLength(entry)
    if (size + bytes > MAX_SIZE) rotate()
    appendFileSync(file(), entry, { encoding: 'utf8', mode: 0o600 })
    size += bytes
  } catch {
    // A full disk or a folder that can't be written mustn't stop anything else
  } finally {
    writing = false
  }
}

/**
 * Starts the log (once the profile folder is known), and sends everything the main process prints to it
 * as well as to the terminal.
 */
export function initLog(): void {
  if (dir) return
  try {
    dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    size = existsSync(file()) ? statSync(file()).size : 0
  } catch {
    dir = null
    return
  }
  const levels = { log: 'info', info: 'info', warn: 'warn', error: 'error' } as const
  for (const [name, level] of Object.entries(levels) as [keyof typeof levels, LogLevel][]) {
    const original = console[name].bind(console)
    console[name] = (...parts: unknown[]): void => {
      original(...parts)
      // What the automated checks of a development build print (their results, the day's menu with its
      // meetings' names) is for the terminal only
      if (typeof parts[0] === 'string' && /^\[(screenshot-js|menubar)\]/.test(parts[0])) return
      log(level, 'main', ...parts)
    }
  }
}

/** The newest entries, oldest first, at most `maxBytes` of them (whole lines) */
export function recentLog(maxBytes = 512 * 1024): string {
  let out = ''
  for (let n = 0; n < FILES && out.length < maxBytes; n++) {
    try {
      if (existsSync(file(n))) out = readFileSync(file(n), 'utf8') + out
    } catch {
      // A file that can't be read is left out
    }
  }
  if (out.length <= maxBytes) return out
  const cut = out.slice(out.length - maxBytes)
  return cut.slice(cut.indexOf('\n') + 1)
}

// --- From the window ----------------------------------------------------------------------------

const RATE = 120
let windowStart = 0
let count = 0

/**
 * An entry the window sent. A window gone wrong may report the same failure many times a second: more than
 * 120 a minute are dropped (and said so once).
 */
export function logFromWindow(level: unknown, text: unknown, now = Date.now()): void {
  if (typeof text !== 'string') return
  if (Math.abs(now - windowStart) > 60_000) {
    windowStart = now
    count = 0
  }
  count++
  if (count > RATE) {
    if (count === RATE + 1) log('warn', 'window', 'More is being reported than is kept; leaving the rest out')
    return
  }
  log(level === 'error' || level === 'warn' ? level : 'info', 'window', text.slice(0, 2 * MAX_ENTRY))
}
