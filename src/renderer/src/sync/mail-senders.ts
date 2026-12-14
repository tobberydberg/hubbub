import { useEffect } from 'react'
import { create } from 'zustand'
import { media } from '@shared/ipc'
import { colleagueOf, limiter, pictureKey, type PictureSources } from '@renderer/lib/mail-senders'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { contactByEmail } from './contacts'
import { ownAddresses } from './mail'
import { msAccountsOf } from './microsoft'
import { directoryPage, serverUserByEmail } from './ms-directory'

// Pictures of the people who send you mail, for Mail's list and reader (Settings → Mail → Reading → Sender
// pictures): your contact's photo, else the picture of the Nextcloud user with that address; then a
// colleague's picture from the directory of a Microsoft 365 account; else none (initials show). Each address
// is looked up once while Hubbub runs, a few at a time; never on an outside service.

/** By pictureKey: the picture, or null for none */
const usePictures = create<{ found: Record<string, string | null> }>(() => ({ found: {} }))

const asked = new Set<string>()
const queue = limiter(3)
/** Looked up again after this long when something went wrong (offline, say) */
const RETRY_MS = 5 * 60_000

async function lookUp(serverId: string, email: string, sources: PictureSources): Promise<string | null> {
  const e = email.toLowerCase()
  if (sources.nextcloud) {
    // You (in Sent, say): your own picture
    const self = useApp.getState().accounts[serverId]?.user?.id
    if (self && ownAddresses(serverId).has(e)) return media.userAvatar(serverId, self, 96)
    const contact = await contactByEmail(serverId, e)
    if (contact?.photo) return contact.photo
    const userId = contact?.userId ?? (await serverUserByEmail(serverId, e))
    if (userId) return media.userAvatar(serverId, userId, 96)
  }
  if (sources.microsoft) {
    for (const account of msAccountsOf(serverId, 'directory')) {
      if (!colleagueOf(account.email, e)) continue
      const { people } = await directoryPage(account.id, e)
      const person = people.find((p) => p.email?.toLowerCase() === e)
      const url = person && (await window.hubbub.microsoft.photo(account.id, person.id))
      if (url) return url
    }
  }
  return null
}

function request(key: string, serverId: string, email: string, sources: PictureSources): void {
  if (asked.has(key)) return
  asked.add(key)
  void queue(() => lookUp(serverId, email, sources)).then(
    (url) => usePictures.setState((s) => ({ found: { ...s.found, [key]: url } })),
    () => {
      usePictures.setState((s) => ({ found: { ...s.found, [key]: null } }))
      setTimeout(() => {
        asked.delete(key)
        usePictures.setState((s) => {
          const found = { ...s.found }
          delete found[key]
          return { found }
        })
      }, RETRY_MS)
    }
  )
}

/**
 * The picture of whoever has this address, as Settings allows (null while it's looked up, and when there's
 * none). `visible`: looked up only once it's on screen
 */
export function useSenderPicture(serverId: string, email: string | undefined, visible = true): string | null {
  const show = usePrefs((s) => s.mailSenderPictures.show)
  const nextcloud = usePrefs((s) => s.mailSenderPictures.nextcloud)
  const microsoft = usePrefs((s) => s.mailSenderPictures.microsoft)
  const key =
    show && email && (nextcloud || microsoft) ? pictureKey(serverId, { nextcloud, microsoft }, email) : ''
  const url = usePictures((s) => (key ? s.found[key] : undefined))
  useEffect(() => {
    if (key && visible && email && url === undefined) request(key, serverId, email, { nextcloud, microsoft })
  }, [key, visible, email, url, serverId, nextcloud, microsoft])
  return url ?? null
}
