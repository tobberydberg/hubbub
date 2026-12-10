import { describe, expect, it } from 'vitest'
import { attachmentFile, attachmentFromApi, sortAttachments, uploadProblem } from './deck-attachments'

// A Deck card's attachments as Deck 1.19's API (1.1) gives them: files in Files shared with the card, and
// older ones Deck keeps itself.

const fileRaw = {
  id: 64,
  cardId: 20,
  type: 'file',
  data: 'plan.pdf',
  createdAt: 1796851859,
  createdBy: 'alice',
  deletedAt: 0,
  extendedData: {
    path: '/Deck/plan.pdf',
    fileid: 1263,
    data: 'plan.pdf',
    filesize: 12345,
    mimetype: 'application/pdf',
    hasPreview: true,
    permissions: 1,
    attachmentCreator: { displayName: 'Alice Test', id: 'alice', email: 'alice@example.test' }
  }
}

const deckRaw = {
  id: 1,
  cardId: 20,
  type: 'deck_file',
  data: 'old.txt',
  createdAt: 1796851000,
  createdBy: 'bob',
  deletedAt: 0,
  extendedData: { filesize: 12, mimetype: 'text/plain', attachmentCreator: { id: 'bob', displayName: 'Bob' } }
}

describe('a card’s attachments', () => {
  it('reads a file in Files, with where it is in your files', () => {
    const a = attachmentFromApi(fileRaw)!
    expect(a).toEqual({
      id: 64,
      cardId: 20,
      type: 'file',
      name: 'plan.pdf',
      size: 12345,
      mime: 'application/pdf',
      path: '/Deck/plan.pdf',
      fileId: '1263',
      hasPreview: true,
      by: { id: 'alice', name: 'Alice Test' },
      at: 1796851859000
    })
    // As Files has it, to open, preview and download it as Files does
    expect(attachmentFile(a)).toEqual({
      path: '/Deck/plan.pdf',
      name: 'plan.pdf',
      folder: false,
      fileId: '1263',
      mime: 'application/pdf',
      size: 12345,
      hasPreview: true,
      shareable: false
    })
  })

  it('reads one Deck keeps itself: not in your files', () => {
    const a = attachmentFromApi(deckRaw)!
    expect(a).toMatchObject({ type: 'deck_file', name: 'old.txt', size: 12, by: { id: 'bob', name: 'Bob' } })
    expect(a.path).toBeUndefined()
    expect(attachmentFile(a)).toBeNull()
  })

  it('leaves out one deleted, and reads what Deck leaves out', () => {
    expect(attachmentFromApi({ ...deckRaw, deletedAt: 1796852000 })).toBeNull()
    const bare = attachmentFromApi({ id: '3', data: 'x.bin', createdBy: 'carol' })!
    expect(bare).toMatchObject({ id: 3, type: 'deck_file', name: 'x.bin', size: null, hasPreview: false })
    expect(bare.mime).toBe('application/octet-stream')
    expect(bare.by).toEqual({ id: 'carol', name: 'carol' })
  })

  it('knows a folder shared with the card', () => {
    const a = attachmentFromApi({
      ...fileRaw,
      extendedData: { ...fileRaw.extendedData, path: '/Shared/Specs', mimetype: 'httpd/unix-directory' }
    })!
    expect(attachmentFile(a)?.folder).toBe(true)
  })

  it('shows the newest first', () => {
    const list = [attachmentFromApi(deckRaw)!, attachmentFromApi(fileRaw)!]
    expect(sortAttachments(list).map((a) => a.id)).toEqual([64, 1])
  })

  it('tells an upload too big for the server from one refused or failed', () => {
    expect(uploadProblem(413)).toBe('tooBig')
    expect(uploadProblem(400, 'The uploaded file exceeds the upload_max_filesize directive in php.ini')).toBe(
      'tooBig'
    )
    expect(uploadProblem(400, 'No file uploaded or file size exceeds maximum of 512 MB')).toBe('tooBig')
    expect(uploadProblem(403, 'Permission denied')).toBe('refused')
    expect(uploadProblem(500, 'Could not write file to disk')).toBe('failed')
    expect(uploadProblem(400, 'Invalid file name')).toBe('failed')
  })
})
