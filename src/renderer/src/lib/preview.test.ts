import { describe, expect, it } from 'vitest'
import {
  chatItems,
  fileItems,
  indexOfKey,
  listSpacePreviews,
  mailItems,
  mergeList,
  stepIndex,
  viewerKey,
  type PreviewItem
} from './preview'

const row = (path: string, folder = false) => ({
  path,
  name: path.split('/').pop()!,
  folder,
  hasPreview: false,
  shareable: true
})

describe('what the viewer steps through', () => {
  it('takes a list of Files in its order, without the folders', () => {
    const items = fileItems('a', [
      row('/Docs', true),
      row('/b.pdf'),
      row('/a.png'),
      row('/Sub', true),
      row('/c.md')
    ])
    expect(items.map((i) => i.name)).toEqual(['b.pdf', 'a.png', 'c.md'])
    expect(items[0].source).toEqual({ kind: 'files', accountId: 'a', path: '/b.pdf', fileId: undefined })
    expect(indexOfKey(items, items[2].key)).toBe(2)
    expect(indexOfKey(items, 'missing')).toBe(0)
  })

  it('takes what a conversation shared, oldest first, each file once', () => {
    const file = (id: string, name: string) => ({
      id,
      name,
      mimetype: 'image/png',
      size: '12',
      'preview-available': 'yes' as const
    })
    const items = chatItems('a', [
      { id: 30, timestamp: 3, actorDisplayName: 'Bob', file: file('3', 'c.png') },
      { id: 10, timestamp: 1, actorDisplayName: 'Ann', file: file('1', 'a.png') },
      { id: 20, timestamp: 2, actorDisplayName: 'Bob' },
      { id: 40, timestamp: 4, actorDisplayName: 'Bob', file: file('1', 'a.png') }
    ])
    expect(items.map((i) => i.name)).toEqual(['a.png', 'c.png'])
    expect(items[0]).toMatchObject({ by: 'Ann', modified: 1000, size: 12, hasPreview: true })
  })

  it('takes a mail’s attachments, then the conversation’s others, without pictures in the text', () => {
    const a = (id: string, name: string, inline = false) => ({ id, name, type: 'x', size: 1, inline })
    const items = mailItems(
      'acc',
      {
        key: 'm1',
        attachments: [a('0', 'logo.png', true), a('1', 'one.pdf'), a('2', 'two.png')],
        from: 'Bob'
      },
      [
        { key: 'm0', attachments: [a('0', 'older.docx')] },
        { key: 'm1', attachments: [a('9', 'dup')] }
      ]
    )
    expect(items.map((i) => i.name)).toEqual(['one.pdf', 'two.png', 'older.docx'])
    expect(items[0].source).toEqual({
      kind: 'mail',
      accountId: 'acc',
      bodyKey: 'm1',
      id: '1',
      notKept: undefined
    })
    expect(items[0].by).toBe('Bob')
  })

  it('stops at either end', () => {
    expect(stepIndex(0, 3, 'prev')).toBe(0)
    expect(stepIndex(1, 3, 'prev')).toBe(0)
    expect(stepIndex(1, 3, 'next')).toBe(2)
    expect(stepIndex(2, 3, 'next')).toBe(2)
    expect(stepIndex(1, 3, 'first')).toBe(0)
    expect(stepIndex(0, 3, 'last')).toBe(2)
    expect(stepIndex(0, 0, 'next')).toBe(0)
  })

  it('keeps the file shown when the whole list comes', () => {
    const it_ = (key: string): PreviewItem => ({ key, name: key, source: { kind: 'url', src: key } })
    const shown = it_('b')
    const fresh = [it_('a'), it_('b'), it_('c')]
    const merged = mergeList([shown], 0, fresh)
    expect(merged.index).toBe(1)
    expect(merged.items[1]).toBe(shown)
    expect(merged.items[0]).toBe(fresh[0])
    // Not in the list read: kept at its end
    const apart = mergeList([shown], 0, [it_('x')])
    expect(apart.items.map((i) => i.key)).toEqual(['x', 'b'])
    expect(apart.index).toBe(1)
    expect(mergeList([shown], 0, [])).toEqual({ items: [shown], index: 0 })
  })
})

describe('keys in the viewer', () => {
  const k = (
    key: string,
    mods: Partial<{ shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}
  ) => ({
    key,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...mods
  })
  const plain = { typing: false, media: false, zoomable: false }

  it('steps, scrolls and closes', () => {
    expect(viewerKey(k('ArrowLeft'), plain)).toBe('prev')
    expect(viewerKey(k('ArrowRight'), plain)).toBe('next')
    expect(viewerKey(k('Home'), plain)).toBe('first')
    expect(viewerKey(k('End'), plain)).toBe('last')
    expect(viewerKey(k('ArrowUp'), plain)).toBe('scrollUp')
    expect(viewerKey(k('ArrowDown'), plain)).toBe('scrollDown')
    expect(viewerKey(k('PageUp'), plain)).toBe('pageUp')
    expect(viewerKey(k('PageDown'), plain)).toBe('pageDown')
    expect(viewerKey(k('Escape'), plain)).toBe('close')
    expect(viewerKey(k('i'), plain)).toBe('details')
    expect(viewerKey(k('I', { shiftKey: true }), plain)).toBe('details')
    expect(viewerKey(k('q'), plain)).toBeNull()
  })

  it('plays and seeks a video or sound; Space closes anything else', () => {
    const media = { ...plain, media: true }
    expect(viewerKey(k(' '), media)).toBe('playPause')
    expect(viewerKey(k(' '), plain)).toBe('close')
    expect(viewerKey(k('ArrowLeft', { shiftKey: true }), media)).toBe('seekBack')
    expect(viewerKey(k('ArrowRight', { shiftKey: true }), media)).toBe('seekForward')
    expect(viewerKey(k('ArrowRight', { shiftKey: true }), plain)).toBe('next')
  })

  it('zooms only what zooms', () => {
    const z = { ...plain, zoomable: true }
    expect(viewerKey(k('+'), z)).toBe('zoomIn')
    expect(viewerKey(k('='), z)).toBe('zoomIn')
    expect(viewerKey(k('-'), z)).toBe('zoomOut')
    expect(viewerKey(k('0'), z)).toBe('zoomFit')
    expect(viewerKey(k('1'), z)).toBe('zoomActual')
    for (const key of ['+', '-', '0', '1']) expect(viewerKey(k(key), plain)).toBeNull()
  })

  it('searches with ⌘F or Ctrl+F and leaves other shortcuts alone', () => {
    expect(viewerKey(k('f', { metaKey: true }), plain)).toBe('find')
    expect(viewerKey(k('F', { ctrlKey: true }), plain)).toBe('find')
    expect(viewerKey(k('c', { metaKey: true }), plain)).toBeNull()
    expect(viewerKey(k('ArrowLeft', { altKey: true }), plain)).toBeNull()
    expect(viewerKey(k('ArrowLeft', { metaKey: true }), plain)).toBeNull()
  })

  it('fires nothing while typing in the viewer’s search box', () => {
    const typing = { typing: true, media: true, zoomable: true }
    for (const key of ['ArrowLeft', 'ArrowRight', ' ', 'Escape', 'i', '+', 'Home'])
      expect(viewerKey(k(key), typing)).toBeNull()
    expect(viewerKey(k('f', { metaKey: true }), typing)).toBeNull()
  })

  it('opens the viewer from Files’ list with Space on a file only', () => {
    expect(listSpacePreviews(k(' '), false)).toBe(true)
    expect(listSpacePreviews(k(' '), true)).toBe(false)
    expect(listSpacePreviews(k(' ', { shiftKey: true }), false)).toBe(false)
    expect(listSpacePreviews(k(' ', { ctrlKey: true }), false)).toBe(false)
    expect(listSpacePreviews(k('Enter'), false)).toBe(false)
  })
})
