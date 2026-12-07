// The relay as a process: configuration from the environment, graceful shutdown on SIGTERM/SIGINT.

import { createApp } from './app.ts'
import { ConfigError, loadConfig } from './config.ts'
import { createLogger } from './log.ts'

const bootLog = createLogger('info')

let app: ReturnType<typeof createApp>
try {
  app = createApp(loadConfig())
} catch (err) {
  bootLog.error(err instanceof ConfigError ? 'invalid configuration' : 'could not start', {
    error: err as Error
  })
  process.exit(2)
}

let stopping = false
const stop = (signal: string) => {
  if (stopping) return
  stopping = true
  app.log.info('signal received', { signal })
  app.shutdown().then(
    () => process.exit(0),
    (err: unknown) => {
      app.log.error('shutdown failed', { error: err as Error })
      process.exit(1)
    }
  )
}
process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))
process.on('unhandledRejection', (reason) => {
  app.log.error('unhandled rejection', {
    error: reason instanceof Error ? reason : new Error(String(reason))
  })
})

app.listen().catch((err: unknown) => {
  app.log.error('could not listen', { error: err as Error })
  process.exit(1)
})
