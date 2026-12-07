/** No server is waited for longer than this, whatever it asks */
const MAX_SECONDS = 3600

/**
 * The seconds a server asks to wait before trying again (its Retry-After header: a number of seconds, or a
 * date), or undefined when it didn't say or what it said makes no sense
 */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number | undefined {
  const value = header?.trim()
  if (!value) return undefined
  if (/^\d+$/.test(value)) return Math.min(Number(value), MAX_SECONDS)
  // A date has a month's name in it; a bare number that isn't whole seconds is nonsense, not a year
  const at = /[a-z]{3}/i.test(value) ? Date.parse(value) : NaN
  if (Number.isNaN(at)) return undefined
  return Math.min(Math.max(0, Math.ceil((at - now) / 1000)), MAX_SECONDS)
}
