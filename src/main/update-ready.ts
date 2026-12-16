// An update downloaded and ready to install stays ready while Hubbub goes on checking for updates: what a
// later check finds only takes its place when it's a newer version. Left running for days, Hubbub would
// otherwise install, on quit, the version it downloaded first, though newer ones came out meanwhile.

/** Whether version `a` (x.y.z) is newer than `b` */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string): number[] => v.split(/[.+-]/, 3).map((x) => parseInt(x, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** What a check reports */
export type CheckEvent =
  { kind: 'checking' | 'not-available' | 'error' } | { kind: 'available'; version: string }

/**
 * Whether what a check reports is shown, with `ready` the version downloaded and ready to install (null when
 * none is): with one ready, only a newer version is; checking, nothing new and a failed check keep it ready.
 */
export function reportsOverReady(ready: string | null, event: CheckEvent): boolean {
  if (ready === null) return true
  return event.kind === 'available' && isNewer(event.version, ready)
}
