import { app, BrowserWindow, session, type WebContents } from 'electron'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_ORIGIN } from './app-protocol'
import { readJson, writeJson } from './storage'

// Hubbub's window moved from file:// to app://hubbub/ (see app-protocol.ts). What the window keeps
// (preferences, drafts, the call log … in localStorage) belongs to the page's origin, so on the first start
// after the update it is copied over once, before the window's own code reads it:
//
// 1. A hidden window opens an empty page on the old origin (file://) and reads everything there. With the
//    file:// privileges turned off (see scripts/after-pack.cjs) a page in app.asar can't be loaded from
//    file:// and a file:// page may not use its storage, so the page is written to the profile folder for
//    the purpose, and this one window has web security off. It shows nothing but that empty page of
//    Hubbub's own, runs only what Hubbub hands it, can't navigate or open windows, and is gone in seconds.
// 2. A second hidden window opens an empty page on app://hubbub/ and writes it all, over what may be there:
//    until the copy is marked done the window never runs on app://hubbub/, so the old origin is what counts.
// 3. Only once that's on the disk is it marked done, in storage-origin.json in the profile.
//
// The old data stays where it was. Stopped half way (the app killed, the computer off), the next start
// simply copies again. It is tried twice; should both fail, the window starts without what it kept, this
// once, and the next start copies again (over what was changed in between: the old data counts more).
//
// Camera, microphone and speaker ids are salted with the origin, so the ones remembered are translated to
// the new origin's ids of the same devices (by kind and name), where that's certain.

export const MIGRATION_FILE = 'storage-origin.json'
const TIMEOUT = 20_000

export interface MigrationMark {
  origin: string
  /** When it was copied, and how many keys */
  at: string
  copied: number
}

export interface Device {
  kind: string
  label: string
  deviceId: string
}

/** Old device ids to new ones: the same kind and name, when the name is there and unique on both sides */
export function deviceIdMap(before: Device[], after: Device[]): Map<string, string> {
  const key = (d: Device): string => `${d.kind}\n${d.label}`
  const unique = (list: Device[]): Map<string, Device> => {
    const seen = new Map<string, Device | null>()
    for (const d of list) {
      if (!d.label || !d.deviceId) continue
      seen.set(key(d), seen.has(key(d)) ? null : d)
    }
    return new Map([...seen].filter((e): e is [string, Device] => e[1] !== null))
  }
  const now = unique(after)
  const map = new Map<string, string>()
  for (const [k, d] of unique(before)) {
    const next = now.get(k)
    if (next && next.deviceId !== d.deviceId) map.set(d.deviceId, next.deviceId)
  }
  return map
}

/** The items to write: the old origin's, with remembered device ids (JSON strings) translated */
export function migrationPlan(items: [string, string][], ids: Map<string, string>): [string, string][] {
  if (!ids.size) return items
  return items.map(([k, v]) => {
    let value = v
    for (const [from, to] of ids) value = value.split(JSON.stringify(from)).join(JSON.stringify(to))
    return [k, value]
  })
}

/** What the window gave back is a list of string pairs, or it isn't used */
export function isItemList(v: unknown): v is [string, string][] {
  return (
    Array.isArray(v) &&
    v.every((e) => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && typeof e[1] === 'string')
  )
}

const READ = `(() => {
  const items = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    items.push([k, localStorage.getItem(k)])
  }
  return items
})()`

const DEVICES = `navigator.mediaDevices.enumerateDevices().then((l) => l.map((d) => ({ kind: d.kind, label: d.label, deviceId: d.deviceId }))).catch(() => [])`

/** Whether a device was chosen: its id is kept as a JSON string of 64 hex digits */
export const hasDeviceIds = (items: [string, string][]): boolean =>
  items.some(([, v]) => /"[0-9a-f]{64}"/.test(v))

const write = (plan: [string, string][]): string => `(() => {
  const plan = ${JSON.stringify(plan)}
  for (const [k, v] of plan) localStorage.setItem(k, v)
  return plan.filter(([k, v]) => localStorage.getItem(k) !== v).length
})()`

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The hidden windows the copy is made in, while it is (they may ask for the device names) */
const copying = new Set<WebContents>()
export const isMigrationWindow = (contents: WebContents): boolean => copying.has(contents)

export interface Migration {
  /** The data is on app://hubbub/ (false: it couldn't be copied this start) */
  done: boolean
  /** Closes the hidden window; called once the app's window is there, so the app doesn't quit in between */
  release: () => void
}

const BLANK = '<!doctype html><meta charset="utf-8"><title>Hubbub</title>'

/** Copies the old origin's stored data to app://hubbub/, once. `blankUrl` is an empty page there. */
export async function migrateStorage(blankUrl: string): Promise<Migration> {
  const none = { release: () => {} }
  const mark = readJson<MigrationMark | null>(MIGRATION_FILE, null)
  if (mark?.origin === APP_ORIGIN) return { done: true, ...none }
  const done = (copied: number): void =>
    writeJson(MIGRATION_FILE, {
      origin: APP_ORIGIN,
      at: new Date().toISOString(),
      copied
    } satisfies MigrationMark)
  // A new profile has nothing to copy
  if (!existsSync(join(app.getPath('userData'), 'Local Storage'))) {
    done(0)
    return { done: true, ...none }
  }

  const hidden = (webSecurity: boolean): BrowserWindow => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        webSecurity
      }
    })
    copying.add(win.webContents)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    return win
  }
  const reader = hidden(false)
  const writer = hidden(true)
  const release = (): void => {
    copying.clear()
    for (const win of [reader, writer]) if (!win.isDestroyed()) win.destroy()
  }
  const blankFile = join(app.getPath('userData'), 'storage-origin.html')
  const copy = (): Promise<number> =>
    Promise.race([
      (async () => {
        writeFileSync(blankFile, BLANK)
        await reader.loadFile(blankFile)
        const items: unknown = await reader.webContents.executeJavaScript(READ)
        if (!isItemList(items)) throw new Error('The old data could not be read')
        if (!items.length) return 0
        // Listing the devices takes seconds the first time: only when one was chosen
        const devices = hasDeviceIds(items)
        const before = devices ? ((await reader.webContents.executeJavaScript(DEVICES)) as Device[]) : []
        await writer.loadURL(blankUrl)
        const after = devices ? ((await writer.webContents.executeJavaScript(DEVICES)) as Device[]) : []
        const plan = migrationPlan(items, deviceIdMap(before, after))
        const wrong = (await writer.webContents.executeJavaScript(write(plan))) as number
        if (wrong) throw new Error(`${wrong} items did not keep their value`)
        // On the disk before it's marked done
        session.defaultSession.flushStorageData()
        await wait(1000)
        return plan.length
      })(),
      wait(TIMEOUT).then(() => {
        throw new Error('Timed out')
      })
    ])
  const started = Date.now()
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const copied = await copy()
        done(copied)
        console.log(`Moved ${copied} stored items to ${APP_ORIGIN} in ${Date.now() - started} ms`)
        return { done: true, release }
      } catch (err) {
        if (attempt >= 2) {
          console.error('Could not move the stored data to the new origin; trying again next start:', err)
          return { done: false, release }
        }
        console.warn('Moving the stored data to the new origin failed; trying again:', err)
      }
    }
  } finally {
    rmSync(blankFile, { force: true })
  }
}
