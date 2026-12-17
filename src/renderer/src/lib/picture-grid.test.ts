import { describe, expect, it } from 'vitest'
import type { RichObjectParameter } from '@shared/talk-types'
import { isPicture, pictureGrid, tilePreviewSize } from './picture-grid'

const pic = (n: number, mimetype = 'image/png'): RichObjectParameter => ({
  type: 'file',
  id: `p${n}`,
  name: `Screenshot ${n}.png`,
  mimetype,
  'preview-available': 'yes'
})
const pdf: RichObjectParameter = {
  type: 'file',
  id: 'd1',
  name: 'Meeting notes.pdf',
  mimetype: 'application/pdf',
  'preview-available': 'yes'
}
const voice: RichObjectParameter = { type: 'file', id: 'a1', name: 'Voice.ogg', mimetype: 'audio/ogg' }
const ids = (fs: RichObjectParameter[] | undefined): string[] => (fs ?? []).map((f) => f.id)

describe('which files are pictures in the grid', () => {
  it('is pictures the server previews', () => {
    expect(isPicture(pic(1))).toBe(true)
    expect(isPicture(pic(1, 'image/jpeg'))).toBe(true)
    // A PDF has a preview, but is a document
    expect(isPicture(pdf)).toBe(false)
    // A picture without a preview (too big, an odd format) stays a card
    expect(isPicture({ ...pic(1), 'preview-available': 'no' })).toBe(false)
    expect(isPicture({ ...pic(1), mimetype: undefined })).toBe(false)
  })

  it('puts the pictures in the grid and the other files under it, each in the order sent', () => {
    const g = pictureGrid([pic(1), pdf, pic(2), voice, pic(3)], true, 'grid')
    expect(ids(g?.tiles)).toEqual(['p1', 'p2', 'p3'])
    expect(ids(g?.rest)).toEqual(['d1', 'a1'])
  })
})

describe('the grid of several pictures', () => {
  it('shows two side by side, and four two by two', () => {
    expect(pictureGrid([pic(1), pic(2)], true, 'grid')).toMatchObject({ wide: false, more: 0 })
    const four = pictureGrid([pic(1), pic(2), pic(3), pic(4)], true, 'grid')
    expect(ids(four?.tiles)).toEqual(['p1', 'p2', 'p3', 'p4'])
    expect(four).toMatchObject({ wide: false, more: 0, next: undefined })
  })

  it('shows three as two on top and the third across the full width', () => {
    expect(pictureGrid([pic(1), pic(2), pic(3)], true, 'grid')?.wide).toBe(true)
    // Not when the third is a document
    expect(pictureGrid([pic(1), pic(2), pdf], true, 'grid')?.wide).toBe(false)
  })

  it('shows the first four of five or more, the fourth saying how many more, which opens the fifth', () => {
    const nine = pictureGrid(
      Array.from({ length: 9 }, (_, i) => pic(i + 1)),
      true,
      'grid'
    )
    expect(ids(nine?.tiles)).toEqual(['p1', 'p2', 'p3', 'p4'])
    expect(nine?.more).toBe(5)
    expect(nine?.next?.id).toBe('p5')
    expect(nine?.wide).toBe(false)
    const five = pictureGrid([pic(1), pic(2), pic(3), pic(4), pdf, pic(5)], true, 'grid')
    expect(five?.more).toBe(1)
    expect(five?.next?.id).toBe('p5')
    expect(ids(five?.rest)).toEqual(['d1'])
  })

  it('makes one picture among other files a grid of one, which shows large', () => {
    const g = pictureGrid([pdf, pic(1)], true, 'grid')
    expect(ids(g?.tiles)).toEqual(['p1'])
    expect(ids(g?.rest)).toEqual(['d1'])
  })
})

describe('when there is no grid', () => {
  it('is file cards when chosen, as before', () => {
    expect(pictureGrid([pic(1), pic(2), pic(3)], true, 'cards')).toBeNull()
  })

  it('is not for a picture sent alone (it shows large) or a message of separate files', () => {
    expect(pictureGrid([pic(1)], false, 'grid')).toBeNull()
    expect(pictureGrid([pic(1), pic(2)], false, 'grid')).toBeNull()
  })

  it('is not for files sent together without a picture', () => {
    expect(pictureGrid([pdf, voice], true, 'grid')).toBeNull()
  })
})

describe('the preview size of a tile', () => {
  it('is larger for the full-width tile', () => {
    expect(tilePreviewSize(false)).toBe(1024)
    expect(tilePreviewSize(true)).toBeGreaterThan(tilePreviewSize(false))
  })
})
