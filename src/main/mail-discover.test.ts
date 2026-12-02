import { describe, expect, it } from 'vitest'
import { parseAutoconfig } from './mail-discover'

describe('parseAutoconfig', () => {
  it('reads the IMAP and SMTP servers, with the user name filled in', () => {
    const xml = `<?xml version="1.0"?>
<clientConfig version="1.1"><emailProvider id="example.com">
  <incomingServer type="pop3"><hostname>pop.example.com</hostname><port>995</port><socketType>SSL</socketType></incomingServer>
  <incomingServer type="imap">
    <hostname>imap.example.com</hostname><port>993</port><socketType>SSL</socketType>
    <username>%EMAILLOCALPART%</username><authentication>password-cleartext</authentication>
  </incomingServer>
  <outgoingServer type="smtp">
    <hostname>smtp.example.com</hostname><port>587</port><socketType>STARTTLS</socketType>
    <username>%EMAILADDRESS%</username>
  </outgoingServer>
</emailProvider></clientConfig>`
    expect(parseAutoconfig(xml, 'anna@example.com')).toEqual({
      imap: { host: 'imap.example.com', port: 993, security: 'tls', username: 'anna' },
      smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'anna@example.com' }
    })
  })
})
