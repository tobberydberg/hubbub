import type { OcsResponse } from '@shared/ipc'
import { saveToDownloads } from './downloads'
import { accountSession, authHeaders, buildUrl, type Credentials } from './http'

// A Deck card's attachments that need more than Hubbub's JSON requests: a file from the computer uploaded
// to a card (Deck's own upload: it keeps the file in your Deck folder in Files and shares it with the
// card), and a card's older attachments Deck keeps itself ("deck_file"), which aren't in anyone's files,
// downloaded through Deck. The window says what failed; nothing else is sent anywhere.

/** Where a card is, as Deck's API finds it */
export interface DeckCardRef {
  boardId: number
  stackId: number
  cardId: number
}

/** Bigger than this isn't read into memory to upload (as in Files): it goes to Files first */
export const MAX_UPLOAD = 1024 ** 3

const id = (v: unknown): number => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new Error('not a Deck id')
  return n
}

const cardPath = (ref: DeckCardRef): string =>
  `/index.php/apps/deck/api/v1.1/boards/${id(ref.boardId)}/stacks/${id(ref.stackId)}/cards/${id(ref.cardId)}`

/** A file name as it may be sent: its last part, without what a file name can't have */
export function uploadName(name: string): string {
  const base = String(name).split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f]/g, '').trim()
  return clean && clean !== '.' && clean !== '..' ? clean.slice(0, 250) : 'file'
}

/** Uploads a file from the computer to a card, through Deck; the attachment as Deck answers */
export async function deckAttachmentUpload(
  creds: Credentials,
  ref: DeckCardRef,
  name: string,
  data: Uint8Array,
  type: string
): Promise<OcsResponse> {
  if (!(data instanceof Uint8Array)) throw new Error('no file')
  if (data.byteLength > MAX_UPLOAD) return { ok: false, status: 413, data: null, headers: {} }
  const form = new FormData()
  form.append('type', 'file')
  form.append('file', new Blob([data], { type: type || 'application/octet-stream' }), uploadName(name))
  const res = await accountSession(creds.id).fetch(
    buildUrl(creds.serverUrl, `${cardPath(ref)}/attachments`),
    {
      method: 'POST',
      headers: { ...authHeaders(creds), Accept: 'application/json' },
      body: form,
      // A large file over a slow line
      signal: AbortSignal.timeout(30 * 60_000)
    }
  )
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
  const message = typeof json?.message === 'string' ? json.message : undefined
  return res.ok
    ? { ok: true, status: res.status, data: json, headers: {} }
    : { ok: false, status: res.status, data: null, headers: {}, error: message || `HTTP ${res.status}` }
}

/** Downloads one of a card's attachments through Deck, to Downloads; where it was saved */
export async function deckAttachmentDownload(
  creds: Credentials,
  ref: DeckCardRef,
  type: string,
  attachmentId: number,
  name: string
): Promise<string> {
  if (type !== 'deck_file' && type !== 'file') throw new Error('not a Deck attachment')
  const res = await accountSession(creds.id).fetch(
    buildUrl(creds.serverUrl, `${cardPath(ref)}/attachments/${type}/${id(attachmentId)}`),
    { headers: authHeaders(creds), signal: AbortSignal.timeout(30 * 60_000) }
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return saveToDownloads(creds.id, uploadName(name), Buffer.from(await res.arrayBuffer()))
}
