import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@renderer': resolve('src/renderer/src')
    }
  },
  test: {
    include: ['src/**/*.test.ts'],
    // `npm run coverage` (CI runs it): what the tests cover, and a floor for the parts where a regression
    // loses or duplicates what people wrote. The floors are what the tests cover today, rounded down: raise
    // them when tests are added, never lower them to let a change through.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts', 'src/renderer/src/sync/offline-test-kit.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      thresholds: {
        // Each folder as a whole
        'src/main/**': { lines: 33, statements: 32, branches: 30, functions: 28 },
        'src/renderer/src/sync/**': { lines: 27, statements: 25, branches: 20, functions: 19 },
        'src/renderer/src/lib/**': { lines: 93, statements: 91, branches: 80, functions: 93 },
        'src/renderer/src/store/**': { lines: 35, statements: 34, branches: 23, functions: 29 },
        'src/shared/**': { lines: 70, statements: 73, branches: 56, functions: 38 },
        // What sends, keeps or replays what people wrote: requests, scheduled mail, the offline queue
        'src/main/http.ts': { lines: 98, branches: 95 },
        'src/main/mail-later.ts': { lines: 97, branches: 90 },
        'src/main/storage.ts': { lines: 94, branches: 85 },
        'src/main/offline.ts': { lines: 90, branches: 79 },
        'src/renderer/src/lib/offline-queue.ts': { lines: 98, branches: 95 },
        'src/renderer/src/sync/engine.ts': { lines: 84, branches: 66 },
        'src/renderer/src/sync/chat.ts': { lines: 98, branches: 87 },
        'src/renderer/src/sync/actions.ts': { lines: 43, branches: 41 },
        'src/renderer/src/sync/offline.ts': { lines: 95, branches: 88 },
        'src/main/chat-outbox.ts': { lines: 95, branches: 92 },
        'src/renderer/src/lib/chat-outbox.ts': { lines: 100, branches: 93 },
        'src/renderer/src/sync/chat-outbox.ts': { lines: 96, branches: 82 },
        'src/renderer/src/sync/calendar-offline.ts': { lines: 98, branches: 92 },
        'src/renderer/src/sync/notes.ts': { lines: 64, branches: 47 },
        'src/renderer/src/sync/tasks.ts': { lines: 38, branches: 30 },
        'src/renderer/src/sync/mail.ts': { lines: 34, branches: 24 }
      }
    }
  }
})
