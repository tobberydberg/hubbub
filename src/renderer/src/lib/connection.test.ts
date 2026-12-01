import { describe, expect, it } from 'vitest'
import { connectionProblem } from './connection'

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
