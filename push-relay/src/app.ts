// Builds the relay from its configuration: store, providers, rate limits and the two HTTP servers.
// main.ts runs it as a process; the tests run it in-process on free ports.

import type http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Config } from './config.ts'
import { createLogger } from './log.ts'
import type { Logger } from './log.ts'
import { createMetrics } from './metrics.ts'
import type { Metrics } from './metrics.ts'
import { networkList, ServerAllowList } from './network.ts'
import type { PushTarget } from './pushtoken.ts'
import { ApnsProvider } from './providers/apns.ts'
import { FakeProvider } from './providers/fake.ts'
import { FcmProvider, parseServiceAccount } from './providers/fcm.ts'
import type { Provider } from './providers/types.ts'
import { RateLimiter } from './ratelimit.ts'
import { Relay } from './relay.ts'
import { createAdminServer, createPublicServer } from './server.ts'
import { MemoryStore } from './store/memory.ts'
import { RedisStore } from './store/redis.ts'
import type { DeviceStore } from './store/types.ts'

export interface App {
  config: Config
  log: Logger
  metrics: Metrics
  store: DeviceStore
  relay: Relay
  providers: { apns: Provider | null; fcm: Provider | null }
  publicServer: http.Server
  adminServer: http.Server
  /** Listens on the configured ports (0 = any free port) and returns the ports in use. */
  listen(): Promise<{ port: number; adminPort: number }>
  /** Stops taking new requests, lets running ones finish, then closes providers and the store. */
  shutdown(): Promise<void>
}

export interface AppOverrides {
  log?: Logger
  store?: DeviceStore
  apns?: Provider | null
  fcm?: Provider | null
  now?: () => number
}

function buildProviders(config: Config, log: Logger): { apns: Provider | null; fcm: Provider | null } {
  let fake: FakeProvider | null = null
  const fakeProvider = () => (fake ??= new FakeProvider(log.child({ provider: 'fake' })))

  let apns: Provider | null = null
  if (config.apns.mode === 'fake') apns = fakeProvider()
  if (config.apns.mode === 'live') {
    apns = new ApnsProvider({ ...config.apns, requestTimeoutMs: config.providerTimeoutMs })
  }

  let fcm: Provider | null = null
  if (config.fcm.mode === 'fake') fcm = fakeProvider()
  if (config.fcm.mode === 'live') {
    const serviceAccount = parseServiceAccount(config.fcm.serviceAccountJson)
    const projectId = config.fcm.projectId ?? serviceAccount.project_id
    if (!projectId) throw new Error('FCM_PROJECT_ID is required: the service account key names no project')
    fcm = new FcmProvider({
      ...config.fcm,
      serviceAccount,
      projectId,
      tokenUrl: config.fcm.tokenUrl ?? serviceAccount.token_uri ?? 'https://oauth2.googleapis.com/token',
      requestTimeoutMs: config.providerTimeoutMs
    })
  }
  return { apns, fcm }
}

function buildStore(config: Config): DeviceStore {
  if (config.store.kind === 'memory') return new MemoryStore(config.deviceTtlMs)
  return new RedisStore(
    { url: config.store.url, password: config.store.password, ca: config.store.ca },
    config.deviceTtlMs,
    config.store.keyPrefix
  )
}

export function createApp(config: Config, overrides: AppOverrides = {}): App {
  const log = overrides.log ?? createLogger(config.logLevel)
  const metrics = createMetrics()
  const store = overrides.store ?? buildStore(config)
  const built = buildProviders(config, log)
  const providers = {
    apns: overrides.apns !== undefined ? overrides.apns : built.apns,
    fcm: overrides.fcm !== undefined ? overrides.fcm : built.fcm
  }
  const apnsEnvironments = config.apns.mode === 'live' ? config.apns.environments : ['production', 'sandbox']
  const route = (target: PushTarget): Provider | null => {
    if (target.platform === 'fcm') return providers.fcm
    return apnsEnvironments.includes(target.environment) ? providers.apns : null
  }

  const relay = new Relay({
    store,
    route,
    log,
    metrics,
    legacyTokens: config.legacyTokens,
    maxRecordsPerDevice: config.maxRecordsPerDevice,
    maxNotificationsPerRequest: config.maxNotificationsPerRequest,
    deviceLimiter: new RateLimiter(config.rates.pushesPerDevice, 200_000, overrides.now),
    registrationLimiter: new RateLimiter(config.rates.registrationsPerDevice, 200_000, overrides.now),
    sendConcurrency: config.sendConcurrency,
    now: overrides.now
  })

  const allowList = new ServerAllowList(config.allowedServers, log)
  let ready = false
  const publicServer = createPublicServer({
    relay,
    log,
    metrics,
    basePath: config.basePath,
    maxBodyBytes: config.maxBodyBytes,
    requestTimeoutMs: config.requestTimeoutMs,
    logClientIp: config.logClientIp,
    trustedProxies: config.trustedProxies.length ? networkList(config.trustedProxies) : null,
    allowList,
    subscriptionKeys: config.subscriptionKeys,
    notificationLimiter: new RateLimiter(config.rates.notificationsPerSource, 100_000, overrides.now),
    registrationLimiter: new RateLimiter(config.rates.registrationsPerSource, 100_000, overrides.now)
  })
  const adminServer = createAdminServer({ metrics, store, isReady: () => ready })

  const listenOn = (server: http.Server, port: number) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, config.host, () => resolve((server.address() as AddressInfo).port))
    })

  return {
    config,
    log,
    metrics,
    store,
    relay,
    providers,
    publicServer,
    adminServer,
    async listen() {
      await allowList.start()
      const adminPort = await listenOn(adminServer, config.adminPort)
      const port = await listenOn(publicServer, config.port)
      ready = true
      log.info('push relay listening', {
        port,
        adminPort,
        basePath: config.basePath || '/',
        store: config.store.kind,
        apns: config.apns.mode,
        fcm: config.fcm.mode,
        openRelay: allowList.open && config.subscriptionKeys.length === 0
      })
      return { port, adminPort }
    },
    async shutdown() {
      ready = false
      log.info('shutting down: not ready any more, finishing requests')
      // Give the load balancer time to stop sending new requests here
      if (config.shutdownDelayMs > 0) await new Promise((r) => setTimeout(r, config.shutdownDelayMs))
      const closed = new Promise<void>((resolve) => publicServer.close(() => resolve()))
      publicServer.closeIdleConnections()
      const timedOut = new Promise<'timeout'>((r) =>
        setTimeout(() => r('timeout'), config.shutdownTimeoutMs).unref()
      )
      if ((await Promise.race([closed, timedOut])) === 'timeout') {
        log.warn('requests still running at the shutdown timeout; closing them')
        publicServer.closeAllConnections()
      }
      allowList.stop()
      await Promise.all([providers.apns?.close(), providers.fcm?.close()])
      await store.close()
      await new Promise<void>((resolve) => {
        adminServer.close(() => resolve())
        adminServer.closeAllConnections()
      })
      log.info('stopped')
    }
  }
}
