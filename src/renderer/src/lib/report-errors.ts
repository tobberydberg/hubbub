// What went wrong in the window, sent to Hubbub's log on this computer (the main process takes secrets
// out of every line; see main/log-redact.ts). Only errors: never what is shown or typed.

/** An error as text for the log or the clipboard: what it says, and where it happened */
export function errorDetails(error: unknown): string {
  if (error instanceof Error) {
    const stack = (error.stack ?? '').split('\n').slice(0, 14).join('\n')
    const head = `${error.name}: ${error.message}`
    // Chromium's stack starts with that line already
    return stack.startsWith(head) ? stack : `${head}\n${stack}`.trimEnd()
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    return String(error)
  }
}

export function reportError(what: string, error: unknown, more = ''): void {
  try {
    window.hubbub.diagnostics.log('error', `${what}: ${errorDetails(error)}${more ? `\n${more}` : ''}`)
  } catch {
    // Reporting must never be what breaks
  }
}

/** Errors nobody caught, anywhere in the window, go to the log */
export function reportUncaughtErrors(): void {
  window.addEventListener('error', (e) => {
    // A picture or script that didn't load is an event without an error: not worth a line
    if (!e.error && !e.message) return
    reportError(
      'Uncaught error',
      e.error ?? e.message,
      e.filename ? `at ${e.filename}:${e.lineno}:${e.colno}` : ''
    )
  })
  window.addEventListener('unhandledrejection', (e) => reportError('Unhandled rejection', e.reason))
}
