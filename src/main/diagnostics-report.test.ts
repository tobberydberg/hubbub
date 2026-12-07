import { describe, expect, it } from 'vitest'
import { buildReport, serverSummary, type DiagnosticsInfo } from './diagnostics-report'

const info: DiagnosticsInfo = {
  when: new Date('2026-12-07T10:00:00Z'),
  app: { version: '0.12.0', packaged: true },
  system: { platform: 'darwin', release: '25.2.0', arch: 'arm64', locale: 'en-GB' },
  versions: { electron: '45.4.1', chrome: '140.0.7339.133', node: '22.20.0' },
  features: { mail: true, calendar: true, notes: false },
  servers: [
    {
      address: 'https://cloud.example.com',
      loginName: 'asmith',
      version: '35.0.3',
      apps: ['notify_push', 'spreed 23.0.1'],
      mail: 'a mail server'
    },
    { address: 'https://other.example.org', loginName: 'alice', version: 'no answer', apps: [], mail: 'none' }
  ],
  names: ['asmith', 'alice', 'Alice Smith', 'mail.example.com'],
  log:
    '2026-12-07T09:59:00.000Z ERROR [main] PROPFIND https://cloud.example.com/remote.php/dav/files/asmith 500\n' +
    '2026-12-07T09:59:01.000Z WARN  [main] [mail] mail.example.com refused alice.smith@example.com\n'
}

describe('buildReport', () => {
  it('says what Hubbub, the computer and the servers are, without saying whose', () => {
    const text = buildReport(info, false)
    expect(text).toContain('Version: 0.12.0\n')
    expect(text).toContain('Electron: 45.4.1 (Chromium 140.0.7339.133, Node 22.20.0)')
    expect(text).toContain('System: darwin 25.2.0 (arm64), language en-GB')
    expect(text).toContain('On: mail, calendar\nOff: notes')
    expect(text).toContain(
      'Server 1: Nextcloud 35.0.3\n  Mail: a mail server\n  Apps: notify_push, spreed 23.0.1'
    )
    expect(text).toContain('Server 2: Nextcloud no answer')
    for (const name of ['example.com', 'example.org', 'asmith', 'alice', 'Address:', 'Signed in as'])
      expect(text).not.toContain(name)
    expect(text).toContain('PROPFIND https://<server 1>/remote.php/dav/files/<name> 500')
    expect(text).toContain('[mail] <server 3> refused <address>')
  })

  it('gives addresses and names when asked', () => {
    const text = buildReport(info, true)
    expect(text).toContain('  Address: https://cloud.example.com\n  Signed in as: asmith')
    expect(text).toContain('PROPFIND https://cloud.example.com/remote.php/dav/files/asmith 500')
    expect(text).toContain('Includes server addresses')
  })

  it('says so when there is nothing', () => {
    const text = buildReport({ ...info, servers: [], features: {}, log: '' }, false)
    expect(text).toContain('== Servers (0) ==')
    expect(text).toContain('On: none')
    expect(text).toContain('== Recent log ==\n(empty)')
  })
})

describe('serverSummary', () => {
  it('reads the version and the apps', () => {
    expect(
      serverSummary({
        version: { major: 35, string: '35.0.3' },
        capabilities: { spreed: { version: '23.0.1', features: ['x'] }, notify_push: { type: [] }, core: {} }
      })
    ).toEqual({ version: '35.0.3', apps: ['core', 'notify_push', 'spreed 23.0.1'] })
  })
  it('copes with an answer that isn’t one', () => {
    expect(serverSummary(null)).toEqual({ version: 'unknown version', apps: [] })
    expect(
      serverSummary({ capabilities: { 'odd name with spaces': {}, ok: { version: { not: 'text' } } } })
    ).toEqual({
      version: 'unknown version',
      apps: ['ok']
    })
  })
})
