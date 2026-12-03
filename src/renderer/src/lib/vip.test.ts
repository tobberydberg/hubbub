import { describe, expect, it } from 'vitest'
import { parseContacts } from './contacts'
import { isVipGroup, vipCard, withVip } from './vip'

describe('VIPs', () => {
  it('adds and removes the group, keeping the others', () => {
    expect(withVip(['Family', 'vip'], false)).toEqual(['Family'])
    expect(withVip(['Family'], true)).toEqual(['Family', 'VIP'])
    expect(withVip(['VIP'], true)).toEqual(['VIP'])
    expect(isVipGroup(' Vip ')).toBe(true)
  })

  it('makes a card that reads back as a VIP, with its user', () => {
    const card = vipCard({ name: 'Bob; Test', emails: ['bob@example.test'], userId: 'bob' }, 'u-1')
    const xml = `<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:response><d:href>/b/u-1.vcf</d:href><d:propstat><d:prop><card:address-data>${card}</card:address-data></d:prop></d:propstat></d:response></d:multistatus>`
    const [c] = parseContacts(xml, { href: '/b/', name: 'Contacts', generated: null })
    expect(c.name).toBe('Bob; Test')
    expect(c.groups).toEqual(['VIP'])
    expect(c.emails.map((e) => e.value)).toEqual(['bob@example.test'])
    expect(c.linkedUser).toBe('bob')
  })
})
