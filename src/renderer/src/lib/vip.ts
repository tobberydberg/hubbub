// VIPs: the people whose messages and mail reach you even during focus time, marked by the group "VIP" on
// their card in your Nextcloud address book (CATEGORIES), so phones and other apps see it too.

export const VIP_GROUP = 'VIP'

export const isVipGroup = (g: string): boolean => g.trim().toLowerCase() === VIP_GROUP.toLowerCase()

/** A card's groups with VIP added or taken away (other groups kept) */
export function withVip(groups: string[], on: boolean): string[] {
  const rest = groups.filter((g) => !isVipGroup(g))
  return on ? [...rest, VIP_GROUP] : rest
}

/** A text value on one line (vCard 3.0 readers differ on escaped ; and , in names, so those stay) */
const esc = (s: string): string => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n')

/** A new card for someone marked VIP who has none of yours yet (vCard 3.0, as Nextcloud Contacts makes) */
export function vipCard(p: { name: string; emails: string[]; userId?: string }, uid: string): string {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'PRODID:-//Hubbub//Contacts//EN',
    `UID:${uid}`,
    `FN:${esc(p.name)}`,
    ...p.emails.map((e) => `EMAIL;TYPE=WORK:${esc(e)}`),
    `CATEGORIES:${VIP_GROUP}`,
    ...(p.userId ? [`X-HUBBUB-USERID:${esc(p.userId)}`] : []),
    'END:VCARD',
    ''
  ].join('\r\n')
}
