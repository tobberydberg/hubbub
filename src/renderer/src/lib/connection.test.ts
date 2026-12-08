import { describe, expect, it } from 'vitest'
import { connectionProblem, isConnectionError } from './connection'

describe('connectionProblem', () => {
  it('says the computer is offline', () => {
    const p = connectionProblem('net::ERR_INTERNET_DISCONNECTED')
    expect(p.kind).toBe('offline')
    expect(p.text).toBe('You’re offline.')
    expect(p.detail).toBe('net::ERR_INTERNET_DISCONNECTED')
  })

  it('tells a server not found from one not answering', () => {
    expect(connectionProblem('net::ERR_NAME_NOT_RESOLVED').kind).toBe('not-found')
    expect(connectionProblem('net::ERR_CONNECTION_REFUSED').kind).toBe('not-answering')
    expect(connectionProblem('net::ERR_CONNECTION_TIMED_OUT').kind).toBe('not-answering')
    // A request that ran out of time
    expect(connectionProblem('aborted').kind).toBe('not-answering')
  })

  it('uses the HTTP status when the server answered', () => {
    expect(connectionProblem('HTTP 503', 503).kind).toBe('unavailable')
    expect(connectionProblem('Internal Server Error', 500)).toMatchObject({
      kind: 'server-error',
      detail: 'Internal Server Error'
    })
  })

  it('says other errors as they came', () => {
    expect(connectionProblem('Nextcloud Talk is not enabled on this server', 404)).toEqual({
      kind: 'other',
      text: 'Nextcloud Talk is not enabled on this server'
    })
    expect(connectionProblem(undefined).text).toBe('The server couldn’t be reached.')
  })
})

describe('isConnectionError', () => {
  it('knows a request that couldn’t reach the server', () => {
    expect(isConnectionError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe(true)
    expect(
      isConnectionError(
        new Error("Error invoking remote method 'dav:object': Error: net::ERR_CONNECTION_REFUSED")
      )
    ).toBe(true)
    expect(isConnectionError({ message: 'Service Unavailable', status: 503 })).toBe(true)
    expect(isConnectionError(new Error('aborted'))).toBe(true)
  })

  it('knows a mail server that can’t be reached', () => {
    expect(isConnectionError(new Error('The server refused the connection; check the port'))).toBe(true)
    expect(isConnectionError(new Error('The server didn’t answer'))).toBe(true)
    expect(isConnectionError(new Error('connect ECONNREFUSED 127.0.0.1:3143'))).toBe(true)
    // The server for sending (SMTP)
    expect(
      isConnectionError(new Error('The server for sending refused the connection; check the port'))
    ).toBe(true)
    expect(
      isConnectionError(
        new Error("Error invoking remote method 'mail:outboxSend': Error: Connection closed unexpectedly")
      )
    ).toBe(true)
  })

  it('leaves the server’s own answers alone', () => {
    expect(isConnectionError(new Error('The user name or password was not accepted'))).toBe(false)
    expect(isConnectionError({ message: 'Not found', status: 404 })).toBe(false)
    expect(isConnectionError(new Error('HTTP 412'))).toBe(false)
  })
})

describe('a mail server that couldn’t be reached, in the main process’s words', () => {
  it('is known in English and Swedish', async () => {
    const en = (await import('@renderer/locales/en/main.json')).default.polish2.imap
    const sv = (await import('@renderer/locales/sv/main.json')).default.polish2.imap
    for (const words of [en, sv])
      for (const key of ['notFound', 'refused', 'noAnswer', 'stopped'] as const)
        for (const said of [words[key], words[`${key}Sending`]])
          expect(
            isConnectionError(new Error(`Error invoking remote method 'mail:send': Error: ${said}`)),
            said
          ).toBe(true)
    expect(isConnectionError(new Error(sv.authFailed))).toBe(false)
  })
})
