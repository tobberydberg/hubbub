import { describe, expect, it, vi } from 'vitest'

// What Hubbub 0.12 left in localStorage (before what's kept had a version), read by this one
const h = vi.hoisted(() => {
  const kept = new Map<string, string>(
    Object.entries({
      'hubbub-drafts': JSON.stringify({ 'acc/room1': 'Half a thought', 'acc/room2': 'Another', 'acc/x': 7 }),
      'hubbub-draft-mentions': JSON.stringify({
        'acc/room1': [{ label: 'Anna Svensson', token: '@"anna"' }],
        'acc/room2': 'not a list'
      }),
      'hubbub-draft-files': JSON.stringify({
        'acc/room1': [
          {
            id: 'f1',
            name: 'plan.pdf',
            size: 1200,
            mime: 'application/pdf',
            upload: { state: 'done', sent: 0, total: 0, path: '/Talk/plan.pdf', draft: true }
          },
          { id: 'f2', name: 'shared.png', path: '/Photos/shared.png', fileId: '42' }
        ],
        'acc/room2': [{ id: 'f3' }]
      }),
      'hubbub-note-drafts': JSON.stringify({
        'acc/12': { content: 'Typed offline', etag: '"abc"' },
        'acc/13': { content: 'No version' }
      })
    })
  )
  globalThis.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k)
  } as Storage
  return { kept }
})

const { useApp } = await import('./app')
const { useAttachments } = await import('./attachments')
const { noteDraft } = await import('./notes')

describe('what an older Hubbub kept in localStorage', () => {
  it('gives back the message drafts and their mentions, leaving out what isn’t one', () => {
    expect(useApp.getState().drafts).toEqual({ 'acc/room1': 'Half a thought', 'acc/room2': 'Another' })
    expect(useApp.getState().draftMentions).toEqual({
      'acc/room1': [{ label: 'Anna Svensson', token: '@"anna"' }]
    })
  })

  it('gives back the files waiting in a message box', () => {
    const files = useAttachments.getState().byDraft
    expect(Object.keys(files)).toEqual(['acc/room1'])
    expect(files['acc/room1'].map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(files['acc/room1'][0].upload?.path).toBe('/Talk/plan.pdf')
  })

  it('gives back the note drafts', () => {
    expect(noteDraft('acc', 12)).toEqual({ content: 'Typed offline', etag: '"abc"' })
    expect(noteDraft('acc', 13)).toBeUndefined()
  })

  it('is stamped with the version it is now', async () => {
    const { STORED_VERSION, VERSION_KEY } = await import('@renderer/lib/stored-state')
    expect(h.kept.get(VERSION_KEY)).toBe(String(STORED_VERSION))
  })
})
