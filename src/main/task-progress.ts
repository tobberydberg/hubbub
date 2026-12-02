import type { BrowserWindow } from 'electron'

// The progress bar on the Dock or taskbar icon: how far the downloads and uploads under way are, together

const tasks = new Map<string, { done: number; total: number }>()
let getWindow: () => BrowserWindow | null = () => null

export function initTaskProgress(window: () => BrowserWindow | null): void {
  getWindow = window
}

/** A task's progress (bytes done of all, all null while unknown); null when it ended */
export function setTaskProgress(key: string, done: number | null, total?: number | null): void {
  if (done === null) tasks.delete(key)
  else tasks.set(key, { done, total: total ?? 0 })
  const all = [...tasks.values()]
  const total_ = all.reduce((n, t) => n + t.total, 0)
  const done_ = all.reduce((n, t) => n + t.done, 0)
  // Above 1: under way, how far unknown
  getWindow()?.setProgressBar(all.length ? (total_ ? Math.min(1, done_ / total_) : 2) : -1)
}
