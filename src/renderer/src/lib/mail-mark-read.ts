// When an opened message counts as read (Settings → Mail → Mark messages read): right away, after a few
// seconds of reading, or only when you mark it. The seconds count only while the message is open on
// screen and the window has focus; opening another message starts again.

/** The choice in Settings: right away ('open', as it was called before), after 3 or 10 seconds, or by hand */
export type MailMarkRead = 'open' | '3s' | '10s' | 'manual'

export const MARK_READ_CHOICES: MailMarkRead[] = ['open', '3s', '10s', 'manual']

/** Milliseconds of reading before a message is marked read: 0 right away, null never by itself */
export function markReadDelay(choice: MailMarkRead | string | undefined): number | null {
  switch (choice) {
    case 'open':
      return 0
    case '10s':
      return 10_000
    case 'manual':
      return null
    default:
      return 3_000
  }
}

/**
 * The choice kept before this setting had seconds: the old default, "when opened", becomes the new
 * default of 3 seconds (it can't be told from a choice made); "manually" stays
 */
export const migrateMarkRead = (old: unknown): MailMarkRead => (old === 'manual' ? 'manual' : '3s')

/**
 * Counts reading time: `done` once `delay` ms have passed while `counting()` says the message is read
 * (open and the window focused), checked every `tick` ms; stops by itself when `gone()` (another message
 * opened, the conversation closed). Returns what stops it.
 */
export function startReadTimer(opts: {
  delay: number
  counting: () => boolean
  gone: () => boolean
  done: () => void
  tick?: number
}): () => void {
  const tick = opts.tick ?? 250
  let read = 0
  const timer = setInterval(() => {
    if (opts.gone()) return stop()
    if (!opts.counting()) return
    read += tick
    if (read >= opts.delay) {
      stop()
      opts.done()
    }
  }, tick)
  function stop(): void {
    clearInterval(timer)
  }
  return stop
}
