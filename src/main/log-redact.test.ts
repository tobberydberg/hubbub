import { describe as group, expect, it } from 'vitest'
import { anonymize, describe, redact } from './log-redact'

group('redact', () => {
  it('leaves ordinary lines as they are', () => {
    for (const line of [
      'Failed to read accounts.json: Unexpected end of JSON input',
      '[mail] server S/MIME Error: HTTP 500',
      'TimeoutError: The server took too long to answer',
      'render-process-gone {"reason":"crashed","exitCode":5}',
      'GET https://cloud.example.com/ocs/v2.php/apps/spreed/api/v4/room 200',
      'Basic authentication failed',
      'The password is wrong',
      '    at davFolder (/Applications/Hubbub.app/Contents/Resources/app.asar/out/main/index.js:239:14)'
    ])
      expect(redact(line)).toBe(line)
  })

  it('takes out sign-in headers, however they are written', () => {
    expect(redact('Authorization: Basic YWxpY2U6aHVudGVyMg==')).toBe('Authorization: <redacted>')
    expect(redact('authorization=Bearer abc.def.ghi')).toBe('authorization=<redacted>')
    expect(redact('Proxy-Authorization: Digest username="alice", response="6629fae4"')).toBe(
      'Proxy-Authorization: <redacted>'
    )
    expect(
      redact('{"Authorization":"Basic YWxpY2U6aHVudGVyMg==","Accept":"application/json"}')
    ).not.toContain('YWxpY2U6aHVudGVyMg')
    expect(redact("headers: { 'authorization': 'Bearer s3cr3tT0ken' }")).not.toContain('s3cr3tT0ken')
  })

  it('takes out tokens given with their kind, wherever they are', () => {
    expect(redact('sent Basic YWxpY2U6aHVudGVyMg== to the server')).toBe(
      'sent Basic <redacted> to the server'
    )
    expect(redact('got "Bearer 0a1b2c3d4e5f"')).toBe('got "Bearer <redacted>"')
    expect(
      redact('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U')
    ).toBe('<redacted>')
  })

  it('takes out cookies', () => {
    expect(redact('Cookie: nc_session_id=abc123; oc_sessionPassphrase=xyz')).toBe('Cookie: <redacted>')
    expect(redact('set-cookie: nc_token=abcdef; Path=/; HttpOnly')).toBe('set-cookie: <redacted>')
    expect(redact('{"cookie":"a=b"}')).not.toContain('a=b')
  })

  it('takes out passwords, tokens and keys given by name', () => {
    expect(redact('password=hunter2')).toBe('password=<redacted>')
    expect(redact('appPassword: "Abcde-fGhij-KlmnO"')).toBe('appPassword: <redacted>')
    expect(redact('{"loginName":"alice","appPassword":"Abcde-fGhij","port":993}')).toBe(
      '{"loginName":"alice","appPassword":<redacted>,"port":993}'
    )
    expect(redact("smtpPassword: 'p w with spaces'")).toBe('smtpPassword: <redacted>')
    expect(redact('refresh_token=0.AXYA&client_secret=shh&scope=openid')).toBe(
      'refresh_token=<redacted>&client_secret=<redacted>&scope=openid'
    )
    expect(redact('passphrase = correct horse')).toBe('passphrase = <redacted> horse')
    expect(redact('"passphrase":"correct horse battery"')).toBe('"passphrase":<redacted>')
    expect(redact('X-Api-Key: 12345')).toBe('X-Api-Key: <redacted>')
    expect(redact('requesttoken: abc:def')).toBe('requesttoken: <redacted>')
    expect(redact('PASSWORD=Hunter2 next')).toBe('PASSWORD=<redacted> next')
    expect(redact('a value with an escaped quote: secret="a\\"b" end')).toBe(
      'a value with an escaped quote: secret=<redacted> end'
    )
  })

  it('takes the name and password out of an address', () => {
    expect(redact('https://alice:hunter2@cloud.example.com/remote.php/dav')).toBe(
      'https://<redacted>@cloud.example.com/remote.php/dav'
    )
    expect(redact('imap://alice%40example.com:pw@mail.example.com:993')).toBe(
      'imap://<redacted>@mail.example.com:993'
    )
    expect(redact('webcal://bob@calendar.example.com/feed.ics')).toBe(
      'webcal://<redacted>@calendar.example.com/feed.ics'
    )
    // An @ further on is part of the path
    expect(redact('https://cloud.example.com/u/@alice')).toBe('https://cloud.example.com/u/@alice')
  })

  it('takes out what follows ? and # in an address', () => {
    expect(redact('GET https://cloud.example.com/index.php/login?token=abc&user=alice failed')).toBe(
      'GET https://cloud.example.com/index.php/login?<redacted> failed'
    )
    expect(redact('http://localhost:53124/callback?code=0.AAA&state=xyz')).toBe(
      'http://localhost:53124/callback?<redacted>'
    )
    expect(redact('https://login.example.com/#access_token=abc')).toBe(
      'https://login.example.com/#<redacted>'
    )
    expect(redact('https://u:p@h.example/p?a=1,b=secretvalue#frag')).toBe(
      'https://<redacted>@h.example/p?<redacted>'
    )
    expect(redact('"url":"https://cal.example.com/secret-feed?key=1","ok":true')).toBe(
      '"url":"https://cal.example.com/secret-feed?<redacted>","ok":true'
    )
    expect(redact('wss://cloud.example.com/push/ws?x=1 and https://b.example/?y=2')).toBe(
      'wss://cloud.example.com/push/ws?<redacted> and https://b.example/?<redacted>'
    )
  })

  it('takes out keys and long codes', () => {
    const key = '-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nlQOYBF…\n=abcd\n-----END PGP PRIVATE KEY BLOCK-----'
    expect(redact(`importing ${key} done`)).toBe('importing <redacted block> done')
    expect(redact('-----BEGIN RSA PRIVATE KEY-----\nMIIEow… cut off')).toBe('<redacted block>')
    expect(redact('-----BEGIN PGP MESSAGE-----\nhQEMA…\n-----END PGP MESSAGE-----')).toBe('<redacted block>')
    expect(redact('fingerprint 0123456789abcdef0123456789ABCDEF01234567 seen')).toBe(
      'fingerprint <redacted> seen'
    )
    // An account's id (a UUID) says nothing
    expect(redact('account 3f2b8c1e-7a4d-4e9b-9c55-0d1e2f3a4b5c')).toBe(
      'account 3f2b8c1e-7a4d-4e9b-9c55-0d1e2f3a4b5c'
    )
  })

  it('takes the user’s name out of paths', () => {
    expect(redact('ENOENT: /Users/someone/Library/Application Support/Hubbub/imap.json')).toBe(
      'ENOENT: /Users/<user>/Library/Application Support/Hubbub/imap.json'
    )
    expect(redact('/home/someone/.config/Hubbub/logs')).toBe('/home/<user>/.config/Hubbub/logs')
    expect(redact('C:\\Users\\Some.One\\AppData\\Roaming\\Hubbub')).toBe(
      'C:\\Users\\<user>\\AppData\\Roaming\\Hubbub'
    )
    expect(redact('file:///Users/someone/Downloads/a.pdf')).toBe('file:///Users/<user>/Downloads/a.pdf')
  })

  it('shortens where in Hubbub’s code something happened', () => {
    expect(
      redact(
        '    at Tripwire (file:///Applications/Hubbub.app/Contents/Resources/app.asar/out/renderer/assets/index-DjEfpB54.js:180164:31)'
      )
    ).toBe('    at Tripwire (index-DjEfpB54.js:180164:31)')
    expect(
      redact(
        'at file:///C:/Users/Some%20One/AppData/Local/Programs/hubbub/resources/app.asar/out/renderer/assets/a.js:1:2'
      )
    ).toBe('at a.js:1:2')
  })

  it('does all of it in one line', () => {
    const line =
      'fetch https://alice:pw@cloud.example.com/x?token=1 with {"Authorization":"Basic YWxpY2U6cHc="} from /Users/alice/app'
    const out = redact(line)
    for (const secret of ['alice:pw', 'token=1', 'YWxpY2U6cHc', '/Users/alice'])
      expect(out).not.toContain(secret)
    expect(out).toContain('cloud.example.com/x')
  })
})

group('describe', () => {
  it('joins what was logged, as the console does', () => {
    expect(describe(['[mail] sync', 3, true, null, undefined])).toBe('[mail] sync 3 true null undefined')
    expect(describe(['x', { a: 1, list: ['b'] }])).toBe('x {"a":1,"list":["b"]}')
  })

  it('gives an error with its kind, code, place and cause', () => {
    const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
    const err = new TypeError('fetch failed', { cause })
    const text = describe(['[push]', err])
    expect(text).toMatch(/^\[push\] TypeError: fetch failed\n\s+at /)
    expect(text).toContain('caused by Error: connect ECONNREFUSED (ECONNREFUSED)')
  })

  it('leaves out fields that hold secrets, by their names', () => {
    const text = describe([
      'creds',
      {
        id: 'acc-1',
        loginName: 'alice',
        appPassword: 'Abcde-fGhij',
        secret: 'c2VjcmV0',
        refresh_token: 'r',
        headers: { Authorization: 'Basic eA==', Cookie: 'a=b', Accept: 'text/plain' },
        smtp: { host: 'mail.example.com', password: 'pw', privateKey: 'k', passphrase: 'p' }
      }
    ])
    for (const secret of ['Abcde-fGhij', 'c2VjcmV0', '"r"', 'eA==', 'a=b', '"pw"', '"k"', '"p"'])
      expect(text).not.toContain(secret)
    expect(text).toContain('"Accept":"text/plain"')
    expect(text).toContain('"host":"mail.example.com"')
  })

  it('leaves out what people wrote: only how long it was', () => {
    const text = describe([
      'failed to send',
      {
        token: 'abc123',
        message: 'Lunch at noon? Don’t tell Sam.',
        subject: 'Re: the surprise',
        body: { html: '<p>Dear all</p>', text: 'Dear all' },
        html: '<p>Dear all</p>',
        data: [{ message: 'hidden too' }],
        status: 500,
        error: 'Internal Server Error'
      }
    ])
    for (const written of ['Lunch', 'surprise', 'Dear all', 'hidden too', 'abc123'])
      expect(text).not.toContain(written)
    expect(text).toContain('"message":"<text, 30 characters>"')
    expect(text).toContain('"status":500')
    expect(text).toContain('"error":"Internal Server Error"')
  })

  it('copes with anything', () => {
    const loop: Record<string, unknown> = { name: 'loop' }
    loop.self = loop
    expect(describe([loop])).toBe('{"name":"loop","self":"<circular>"}')
    expect(describe([new Uint8Array(1200)])).toBe('"<1200 bytes>"')
    expect(describe([{ a: { b: { c: { d: { e: 1 } } } } }])).toBe('{"a":{"b":{"c":{"d":"<object>"}}}}')
    expect(describe([Array.from({ length: 30 }, (_, i) => i)])).toContain('… 10 more')
    expect(describe([{ long: 'x'.repeat(2000) }]).length).toBeLessThan(600)
    expect(describe([() => 1, 10n, Symbol('s')])).toBe('"<function>" "10" "Symbol(s)"')
    expect(describe([{ at: new Date(0) }])).toBe('{"at":"1970-01-01T00:00:00.000Z"}')
  })
})

group('anonymize', () => {
  it('gives each server a number instead of its address', () => {
    const text =
      'GET https://cloud.example.com/ocs/x 500\nGET https://other.example.org:8443/y 200\nPROPFIND https://cloud.example.com/remote.php/dav 207'
    expect(anonymize(text)).toBe(
      'GET https://<server 1>/ocs/x 500\nGET https://<server 2>/y 200\nPROPFIND https://<server 1>/remote.php/dav 207'
    )
  })

  it('takes out mail addresses, IP addresses and the names given', () => {
    const text =
      'alice.smith@example.com could not reach cloud.example.com (192.168.1.20, [fe80::1]); signed in as Alice Smith (asmith) on http://127.0.0.1:8090/x'
    const out = anonymize(text, ['cloud.example.com', 'Alice Smith', 'asmith', 'al'])
    expect(out).toBe(
      '<address> could not reach <server 2> (<address>, <address>); signed in as <name> (<name>) on http://<server 1>/x'
    )
  })

  it('keeps addresses already made safe, and versions', () => {
    expect(anonymize('https://<redacted>@cloud.example.com/x?<redacted>')).toBe(
      'https://<server 1>/x?<redacted>'
    )
    expect(anonymize('Hubbub 0.12.0, Nextcloud 35.0.3, electron@45.4.1')).toBe(
      'Hubbub 0.12.0, Nextcloud 35.0.3, electron@45.4.1'
    )
    expect(anonymize('file:///Users/<user>/x.pdf')).toBe('file:///Users/<user>/x.pdf')
  })

  it('numbers the servers given first, in their order, with or without their port', () => {
    const text =
      'https://b.example.org/x then https://a.example.com:8443/y; a.example.com answered, localhost:8090 too'
    expect(anonymize(text, [], ['a.example.com:8443', 'localhost:8090'])).toBe(
      'https://<server 3>/x then https://<server 1>/y; <server 1> answered, <server 2> too'
    )
  })
})
