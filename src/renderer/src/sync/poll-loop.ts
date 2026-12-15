/**
 * A check that repeats some time after it last finished, and can be asked for right away. There is
 * never more than one check running and never more than one timer waiting: asking during a check
 * makes it run once more when it's done, instead of starting a second loop beside the first.
 */
export class PollLoop {
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private again = false
  private stopped = false
  /** When the last check finished */
  private doneAt = Date.now()

  constructor(
    /** One check; resolving with false ends the loop (until now() is called) */
    private readonly check: () => Promise<boolean | void>,
    /** The wait after a check, in ms; asked anew for each wait */
    private readonly interval: number | (() => number)
  ) {}

  /** Checks after the interval, and from then on; nothing when it already does */
  start(): void {
    if (this.timer || this.running) return
    this.doneAt = Date.now()
    this.schedule()
  }

  /**
   * The interval changed: the check that waits comes the new interval after the last one finished (at
   * once when that is past). Nothing while a check runs (it waits the new interval after) or the loop ended.
   */
  retime(): void {
    if (!this.timer || this.running || this.stopped) return
    this.schedule(Math.max(this.doneAt + this.wait() - Date.now(), 0))
  }

  /** Checks now; during a check, once more right after it */
  now(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.clear()
    this.running = this.run().finally(() => (this.running = null))
    return this.running
  }

  stop(): void {
    this.stopped = true
    this.clear()
  }

  private async run(): Promise<void> {
    let goOn = true
    do {
      this.again = false
      try {
        goOn = (await this.check()) !== false
      } catch {
        // The next round tries again
      }
    } while (this.again && goOn && !this.stopped)
    this.doneAt = Date.now()
    if (goOn) this.schedule()
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private wait(): number {
    return typeof this.interval === 'number' ? this.interval : this.interval()
  }

  private schedule(wait = this.wait()): void {
    this.clear()
    if (this.stopped) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.now()
    }, wait)
  }
}
