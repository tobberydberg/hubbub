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

  constructor(
    /** One check; resolving with false ends the loop (until now() is called) */
    private readonly check: () => Promise<boolean | void>,
    private readonly interval: number
  ) {}

  /** Checks after the interval, and from then on */
  start(): void {
    this.schedule()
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
    if (goOn) this.schedule()
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private schedule(): void {
    this.clear()
    if (this.stopped) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.now()
    }, this.interval)
  }
}
