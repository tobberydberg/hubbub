// A small Prometheus registry (text exposition format 0.0.4): counters, gauges and histograms with
// labels. Label values come from fixed sets chosen in code (route names, results, providers), never
// from request data, so the number of series stays bounded.

type Labels = Record<string, string>

const escapeLabel = (v: string): string => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"')

function labelKey(labels: Labels | undefined): string {
  if (!labels) return ''
  const keys = Object.keys(labels).sort()
  if (keys.length === 0) return ''
  return '{' + keys.map((k) => `${k}="${escapeLabel(labels[k] ?? '')}"`).join(',') + '}'
}

interface Metric {
  render(): string
}

export class Counter implements Metric {
  private readonly values = new Map<string, number>()
  readonly name: string
  readonly help: string

  constructor(name: string, help: string) {
    this.name = name
    this.help = help
  }
  inc(labels?: Labels, by = 1): void {
    const key = labelKey(labels)
    this.values.set(key, (this.values.get(key) ?? 0) + by)
  }
  get(labels?: Labels): number {
    return this.values.get(labelKey(labels)) ?? 0
  }
  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`]
    for (const [k, v] of this.values) lines.push(`${this.name}${k} ${v}`)
    return lines.join('\n')
  }
}

export class Gauge implements Metric {
  private readonly values = new Map<string, number>()
  readonly name: string
  readonly help: string
  private readonly collect?: () => number

  constructor(name: string, help: string, collect?: () => number) {
    this.name = name
    this.help = help
    this.collect = collect
  }
  set(value: number, labels?: Labels): void {
    this.values.set(labelKey(labels), value)
  }
  inc(labels?: Labels, by = 1): void {
    const key = labelKey(labels)
    this.values.set(key, (this.values.get(key) ?? 0) + by)
  }
  dec(labels?: Labels, by = 1): void {
    this.inc(labels, -by)
  }
  get(labels?: Labels): number {
    return this.values.get(labelKey(labels)) ?? 0
  }
  render(): string {
    if (this.collect) this.values.set('', this.collect())
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} gauge`]
    for (const [k, v] of this.values) lines.push(`${this.name}${k} ${v}`)
    return lines.join('\n')
  }
}

export class Histogram implements Metric {
  private readonly series = new Map<
    string,
    { labels: Labels; counts: number[]; sum: number; count: number }
  >()
  readonly name: string
  readonly help: string
  readonly buckets: number[]

  constructor(
    name: string,
    help: string,
    buckets: number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
  ) {
    this.name = name
    this.help = help
    this.buckets = buckets
  }
  observe(value: number, labels: Labels = {}): void {
    const key = labelKey(labels)
    let s = this.series.get(key)
    if (!s) {
      s = { labels, counts: this.buckets.map(() => 0), sum: 0, count: 0 }
      this.series.set(key, s)
    }
    for (let i = 0; i < this.buckets.length; i++) if (value <= (this.buckets[i] ?? 0)) s.counts[i]! += 1
    s.sum += value
    s.count += 1
  }
  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`]
    for (const s of this.series.values()) {
      this.buckets.forEach((b, i) =>
        lines.push(`${this.name}_bucket${labelKey({ ...s.labels, le: String(b) })} ${s.counts[i]}`)
      )
      lines.push(`${this.name}_bucket${labelKey({ ...s.labels, le: '+Inf' })} ${s.count}`)
      lines.push(`${this.name}_sum${labelKey(s.labels)} ${s.sum}`)
      lines.push(`${this.name}_count${labelKey(s.labels)} ${s.count}`)
    }
    return lines.join('\n')
  }
}

export class Registry {
  private readonly metrics: Metric[] = []
  register<T extends Metric>(m: T): T {
    this.metrics.push(m)
    return m
  }
  render(): string {
    return this.metrics.map((m) => m.render()).join('\n') + '\n'
  }
}

/** The relay's metrics. Created once per process (or per test). */
export function createMetrics() {
  const registry = new Registry()
  const started = Date.now()
  return {
    registry,
    httpRequests: registry.register(
      new Counter('push_relay_http_requests_total', 'HTTP requests by route and status code')
    ),
    httpDuration: registry.register(
      new Histogram('push_relay_http_request_duration_seconds', 'HTTP request duration by route')
    ),
    notifications: registry.register(
      new Counter(
        'push_relay_notifications_total',
        'Notifications received from Nextcloud servers, by outcome (sent, failed, unknown, rejected reason)'
      )
    ),
    pushes: registry.register(
      new Counter('push_relay_pushes_total', 'Pushes handed to a provider, by provider, push type and result')
    ),
    providerDuration: registry.register(
      new Histogram('push_relay_provider_request_duration_seconds', 'Time a provider took to answer')
    ),
    registrations: registry.register(
      new Counter('push_relay_device_registrations_total', 'Device registrations and removals by outcome')
    ),
    rateLimited: registry.register(
      new Counter('push_relay_rate_limited_total', 'Requests or pushes refused by a rate limit, by scope')
    ),
    storeErrors: registry.register(
      new Counter('push_relay_store_errors_total', 'Errors talking to the device store, by operation')
    ),
    inFlight: registry.register(new Gauge('push_relay_http_in_flight', 'HTTP requests being handled')),
    uptime: registry.register(
      new Gauge('push_relay_uptime_seconds', 'Seconds since the process started', () =>
        Math.round((Date.now() - started) / 1000)
      )
    ),
    memory: registry.register(
      new Gauge(
        'push_relay_resident_memory_bytes',
        'Resident memory of the process',
        () => process.memoryUsage().rss
      )
    )
  }
}

export type Metrics = ReturnType<typeof createMetrics>
