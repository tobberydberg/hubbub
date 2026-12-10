import type { BrowserWindow } from 'electron'
import type { OutgoingMail } from '@shared/mail'
import { cleanParts, type GraphRequest, type MsAccountInfo, type MsSignInInput } from '@shared/microsoft'
import { getAccount } from './accounts'
import { mimeOf } from './mail-send'
import {
  builtInClientId,
  cancelSignIn,
  graph,
  graphPhoto,
  knownMicrosoft,
  listMicrosoft,
  removeMicrosoft,
  signInMicrosoft,
  updateMicrosoft,
  watchMicrosoft
} from './microsoft'
import { mt } from './i18n'

// The window's requests about Microsoft accounts: signing in and out, Graph requests, and sending mail
// put together here (so signing, encrypting and attachments from Nextcloud work as for a mail server).

type Handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => void

const METHODS = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE'])

function account(id: unknown): string {
  if (typeof id !== 'string' || !knownMicrosoft(id)) throw new Error(mt('polish2.microsoft.unknownAccount'))
  return id
}

function request(v: unknown): GraphRequest {
  const r = v as GraphRequest
  if (!r || typeof r.path !== 'string' || !METHODS.has(r.method)) throw new Error('Invalid Graph request')
  return {
    method: r.method,
    path: r.path,
    ...(r.query && typeof r.query === 'object' ? { query: r.query } : {}),
    ...(r.body !== undefined ? { body: r.body } : {}),
    ...(r.headers && typeof r.headers === 'object'
      ? {
          headers: Object.fromEntries(
            Object.entries(r.headers).filter(([k]) => /^(prefer|consistencylevel|if-match)$/i.test(k))
          )
        }
      : {})
  }
}

const host = (id: unknown): string => {
  if (typeof id !== 'string' || !getAccount(id)) throw new Error(mt('polish2.common.unknownAccount'))
  return id
}

export function registerMicrosoftIpc(handle: Handle, getWindow: () => BrowserWindow | null): void {
  watchMicrosoft(getWindow)
  handle('ms:list', () => listMicrosoft())
  handle('ms:builtInClientId', () => builtInClientId())
  handle('ms:signIn', (input: MsSignInInput) => {
    if (!input || !getAccount(input.serverId)) throw new Error(mt('polish2.microsoft.chooseServer'))
    return signInMicrosoft({
      clientId: String(input.clientId ?? ''),
      tenant: String(input.tenant ?? 'common'),
      mode: input.mode === 'hub' ? 'hub' : 'integrated',
      serverId: input.serverId,
      parts: cleanParts(input.parts),
      ...(typeof input.replaces === 'string' ? { replaces: input.replaces } : {})
    })
  })
  handle('ms:cancelSignIn', () => cancelSignIn())
  handle('ms:update', (id: string, patch: Partial<MsAccountInfo>) => {
    if (patch?.serverId !== undefined) host(patch.serverId)
    return updateMicrosoft(account(id), patch ?? {})
  })
  handle('ms:remove', (id: string) => removeMicrosoft(account(id)))
  handle('ms:graph', (id: string, req: GraphRequest) => graph(account(id), request(req)))
  // Someone in the directory: their id (or sign-in name)
  handle('ms:photo', (id: string, userId: string) =>
    typeof userId === 'string' && /^[\w.@'+-]{1,200}$/.test(userId) ? graphPhoto(account(id), userId) : null
  )
  handle('ms:sendMail', async (id: string, hostId: string, mail: OutgoingMail) => {
    const raw = await mimeOf(host(hostId), mail)
    const res = await graph(account(id), {
      method: 'POST',
      path: '/me/sendMail',
      headers: { 'Content-Type': 'text/plain' },
      body: raw.toString('base64')
    })
    if (!res.ok) throw new Error(res.error || mt('polish2.microsoft.notSent'))
  })
  handle('ms:saveDraft', async (id: string, hostId: string, mail: OutgoingMail, replaces?: string) => {
    const ms = account(id)
    const raw = await mimeOf(host(hostId), mail, true)
    const res = await graph<{ id?: string }>(ms, {
      method: 'POST',
      path: '/me/messages',
      headers: { 'Content-Type': 'text/plain' },
      body: raw.toString('base64')
    })
    if (!res.ok || !res.data?.id) throw new Error(res.error || mt('polish2.microsoft.draftNotSaved'))
    if (typeof replaces === 'string' && replaces)
      await graph(ms, { method: 'DELETE', path: `/me/messages/${encodeURIComponent(replaces)}` }).catch(
        () => undefined
      )
    return res.data.id
  })
}
