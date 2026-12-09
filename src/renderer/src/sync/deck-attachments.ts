import { create } from 'zustand'
import { t } from '@renderer/i18n'
import { deck } from '@renderer/api/deck'
import { errorText } from '@renderer/lib/connection'
import type { DeckCard } from '@renderer/lib/deck'
import {
  attachmentFile,
  MAX_ATTACHMENT,
  sortAttachments,
  uploadProblem,
  type DeckAttachment
} from '@renderer/lib/deck-attachments'
import type { DavFile } from '@renderer/lib/files'
import { setApp, showToast } from '@renderer/store/app'
import { showView } from './actions'
import { openFile, openPlace } from './file-browser'
import { downloadToComputer } from './files'
import { openOnComputer } from './files-outside'
import { online, replaceCard } from './deck'
import { serverReachable } from './offline'

// A card's attachments in Hubbub: read when its details open, opened, previewed and downloaded as Files
// does (a file in Files opens in its viewer, or in this computer's app for it), added from the computer
// (Deck's own upload: into your Deck folder in Files, shared with the card) or from your files (shared
// with the card, as on the web), and taken off. All need the connection.

interface AttachmentsState {
  /** Per "account/card": its attachments, newest first, once read */
  byCard: Record<string, DeckAttachment[]>
  /** Per "account/card": the names of the files on their way up */
  uploading: Record<string, string[]>
}

export const useDeckAttachments = create<AttachmentsState>(() => ({ byCard: {}, uploading: {} }))

const key = (accountId: string, cardId: number): string => `${accountId}/${cardId}`

const errorOf = (err: unknown): string =>
  errorText(err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** The attachments as read, and the card's count with them */
function setList(accountId: string, boardId: number, card: DeckCard, list: DeckAttachment[]): void {
  const k = key(accountId, card.id)
  useDeckAttachments.setState((s) => ({ byCard: { ...s.byCard, [k]: sortAttachments(list) } }))
  if (card.attachments !== list.length)
    replaceCard(accountId, boardId, card.id, (c) => ({ ...c, attachments: list.length }))
}

/** Reads a card's attachments (a card made offline and not sent yet has none) */
export async function loadAttachments(accountId: string, boardId: number, card: DeckCard): Promise<void> {
  if (card.id < 0 || !serverReachable(accountId)) return
  try {
    setList(accountId, boardId, card, await deck(accountId).attachments(boardId, card.stackId, card.id))
  } catch (err) {
    console.warn('[deck] attachments', err)
  }
}

function uploading(accountId: string, cardId: number, name: string, on: boolean): void {
  const k = key(accountId, cardId)
  useDeckAttachments.setState((s) => {
    const now = s.uploading[k] ?? []
    return { uploading: { ...s.uploading, [k]: on ? [...now, name] : now.filter((n) => n !== name) } }
  })
}

/** Uploads files from the computer to a card, one after the other; how many were attached */
export async function uploadAttachments(
  accountId: string,
  boardId: number,
  card: DeckCard,
  files: File[]
): Promise<number> {
  if (!files.length || card.id < 0) return 0
  if (!serverReachable(accountId)) {
    showToast(t('deck:deck.notices.needsConnection'), 'error')
    return 0
  }
  let done = 0
  for (const file of files) {
    // Read whole into memory on the way: very large files go to Files first, which uploads in parts
    if (file.size > MAX_ATTACHMENT) {
      showToast(t('deck:deck2.attachments.tooBigHere', { name: file.name }), 'error')
      continue
    }
    uploading(accountId, card.id, file.name, true)
    try {
      const res = await window.hubbub.deckAttachments.upload(
        accountId,
        { boardId, stackId: card.stackId, cardId: card.id },
        file.name,
        new Uint8Array(await file.arrayBuffer()),
        file.type
      )
      if (res.ok) done++
      else {
        const problem = uploadProblem(res.status, res.error)
        showToast(
          problem === 'tooBig'
            ? t('deck:deck2.attachments.tooBigServer', { name: file.name })
            : problem === 'refused'
              ? t('deck:deck2.attachments.refused')
              : t('deck:deck2.attachments.uploadFailed', { name: file.name, error: res.error ?? '' }),
          'error'
        )
      }
    } catch (err) {
      showToast(t('deck:deck2.attachments.uploadFailed', { name: file.name, error: errorOf(err) }), 'error')
    } finally {
      uploading(accountId, card.id, file.name, false)
    }
  }
  if (done) await loadAttachments(accountId, boardId, card)
  return done
}

/** Attaches files of yours from Files to a card; how many were */
export async function attachFromFiles(
  accountId: string,
  boardId: number,
  card: DeckCard,
  files: DavFile[]
): Promise<number> {
  if (card.id < 0) return 0
  let done = 0
  for (const f of files) {
    const made = await online(accountId, async () => {
      await deck(accountId).attachFromFiles(card.id, f.path)
      return true
    })
    if (made) done++
  }
  if (done) await loadAttachments(accountId, boardId, card)
  return done
}

/** Asks, then takes an attachment off a card (a file stays in Files: only its share with the card goes) */
export function removeAttachment(
  accountId: string,
  boardId: number,
  card: DeckCard,
  a: DeckAttachment
): void {
  setApp({
    modal: {
      type: 'confirm',
      title: t('deck:deck2.attachments.removeTitle', { name: a.name }),
      body:
        a.type === 'file'
          ? t('deck:deck2.attachments.removeBodyFile')
          : t('deck:deck2.attachments.removeBodyDeck'),
      confirmLabel: t('deck:deck2.attachments.remove'),
      danger: true,
      onConfirm: async () => {
        const gone = await online(accountId, async () => {
          await deck(accountId).deleteAttachment(boardId, card.stackId, card.id, a)
          return true
        })
        if (!gone) return
        const list = useDeckAttachments.getState().byCard[key(accountId, card.id)] ?? []
        setList(
          accountId,
          boardId,
          card,
          list.filter((x) => !(x.id === a.id && x.type === a.type))
        )
      }
    }
  })
}

/** Opens an attachment as Files opens the file: its viewer, an app of the server, or this computer's app */
export function openAttachment(accountId: string, boardId: number, card: DeckCard, a: DeckAttachment): void {
  const f = attachmentFile(a)
  if (!f) return void downloadAttachment(accountId, boardId, card, a)
  if (f.folder) {
    openPlace(accountId, { kind: 'folder', path: f.path })
    showView(accountId, 'files')
    return
  }
  openFile(accountId, f)
}

/** Opens an attachment in this computer's app for it (a file in Files only) */
export function openAttachmentOnComputer(accountId: string, a: DeckAttachment): void {
  const f = attachmentFile(a)
  if (f && !f.folder) void openOnComputer(accountId, { path: f.path, name: f.name, mime: f.mime })
}

/** Downloads an attachment to the Downloads folder (it shows in the downloads list) */
export async function downloadAttachment(
  accountId: string,
  boardId: number,
  card: DeckCard,
  a: DeckAttachment
): Promise<void> {
  const f = attachmentFile(a)
  if (f) return downloadToComputer(accountId, f.path, f.name)
  try {
    await window.hubbub.deckAttachments.download(
      accountId,
      { boardId, stackId: card.stackId, cardId: card.id },
      a.type,
      a.id,
      a.name
    )
    showToast(t('deck:deck2.attachments.downloaded', { name: a.name }))
  } catch (err) {
    showToast(t('deck:deck2.attachments.downloadFailed', { name: a.name, error: errorOf(err) }), 'error')
  }
}
