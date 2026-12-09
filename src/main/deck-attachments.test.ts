import { beforeEach, describe, expect, it, vi } from 'vitest'

// Uploading a file from the computer to a Deck card through Deck's own upload, and downloading one of a
// card's attachments through Deck: only to the card asked for, and failures told as Deck tells them.

const fetches: { url: string; init: RequestInit }[] = []
let answer: () => Response = () => new Response('{}')
const saved: { accountId: string; name: string; data: Buffer }[] = []

vi.mock('./http', () => ({
  accountSession: () => ({
    fetch: (url: string, init: RequestInit) => {
      fetches.push({ url, init })
      return Promise.resolve(answer())
    }
  }),
  authHeaders: () => ({ Authorization: 'Basic x' }),
  buildUrl: (server: string, path: string) => `${server}${path}`
}))
vi.mock('./downloads', () => ({
  saveToDownloads: async (accountId: string, name: string, data: Buffer) => {
    saved.push({ accountId, name, data })
    return `/Downloads/${name}`
  }
}))

const { deckAttachmentDownload, deckAttachmentUpload, uploadName, MAX_UPLOAD } =
  await import('./deck-attachments')

const creds = { id: 'acc', serverUrl: 'https://cloud.example.com', loginName: 'anna', appPassword: 'pw' }
const card = { boardId: 7, stackId: 16, cardId: 20 }

beforeEach(() => {
  fetches.length = 0
  saved.length = 0
})

describe('uploading to a card', () => {
  it('sends the file to Deck as a file attachment, and gives back what Deck answered', async () => {
    answer = () => new Response(JSON.stringify({ id: 64, type: 'file', data: 'plan.pdf' }), { status: 200 })
    const res = await deckAttachmentUpload(
      creds,
      card,
      'plan.pdf',
      new Uint8Array([1, 2, 3]),
      'application/pdf'
    )
    expect(res).toMatchObject({ ok: true, status: 200, data: { id: 64 } })
    expect(fetches[0].url).toBe(
      'https://cloud.example.com/index.php/apps/deck/api/v1.1/boards/7/stacks/16/cards/20/attachments'
    )
    expect(fetches[0].init.method).toBe('POST')
    const form = fetches[0].init.body as FormData
    expect(form.get('type')).toBe('file')
    const file = form.get('file') as File
    expect(file.name).toBe('plan.pdf')
    expect(file.size).toBe(3)
    expect(file.type).toBe('application/pdf')
  })

  it('tells what Deck said when it refuses', async () => {
    answer = () =>
      new Response(
        JSON.stringify({ status: 400, message: 'No file uploaded or file size exceeds maximum of 2 MB' }),
        {
          status: 400
        }
      )
    const res = await deckAttachmentUpload(creds, card, 'big.zip', new Uint8Array(4), '')
    expect(res).toMatchObject({
      ok: false,
      status: 400,
      error: 'No file uploaded or file size exceeds maximum of 2 MB'
    })
    // The web server refused it before Deck saw it
    answer = () => new Response('<html>413</html>', { status: 413 })
    expect(await deckAttachmentUpload(creds, card, 'big.zip', new Uint8Array(4), '')).toMatchObject({
      ok: false,
      status: 413,
      error: 'HTTP 413'
    })
  })

  it('sends a name without folders, and only to a card by its ids', async () => {
    expect(uploadName('../../etc/passwd')).toBe('passwd')
    expect(uploadName('C:\\Users\\a\\notes.txt')).toBe('notes.txt')
    expect(uploadName('..')).toBe('file')
    expect(uploadName('a\u0000b.txt')).toBe('ab.txt')
    await expect(
      deckAttachmentUpload(
        creds,
        { ...card, cardId: '20/../../x' as unknown as number },
        'a',
        new Uint8Array(1),
        ''
      )
    ).rejects.toThrow()
    expect(fetches).toEqual([])
    expect(MAX_UPLOAD).toBe(1024 ** 3)
  })
})

describe('downloading an attachment', () => {
  it('saves one Deck keeps itself to Downloads, under its name', async () => {
    answer = () => new Response('hello', { status: 200 })
    const where = await deckAttachmentDownload(creds, card, 'deck_file', 1, 'old.txt')
    expect(where).toBe('/Downloads/old.txt')
    expect(fetches[0].url).toBe(
      'https://cloud.example.com/index.php/apps/deck/api/v1.1/boards/7/stacks/16/cards/20/attachments/deck_file/1'
    )
    expect(saved[0]).toMatchObject({ accountId: 'acc', name: 'old.txt' })
    expect(saved[0].data.toString()).toBe('hello')
  })

  it('refuses other kinds, and says when Deck doesn’t have it', async () => {
    await expect(deckAttachmentDownload(creds, card, '../boards', 1, 'x')).rejects.toThrow()
    answer = () => new Response(null, { status: 404 })
    await expect(deckAttachmentDownload(creds, card, 'file', 9, 'x')).rejects.toThrow('HTTP 404')
    expect(saved).toEqual([])
  })
})
