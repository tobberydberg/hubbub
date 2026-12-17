import type { RichObjectParameter } from '@shared/talk-types'

// Several pictures sent together in one message (Settings → Appearance → Conversations): as a grid of
// tiles, two by two, as in Teams ('grid'), or each a file card as before ('cards'). One picture alone always
// shows large. Other files of the message keep their cards and players, under the pictures.

export type GroupedPictures = 'grid' | 'cards'

/** Tiles shown at most; past that the last one says how many more there are */
export const GRID_MAX = 4

/** A picture the server makes a preview of, which shows as a picture rather than a file card */
export function isPicture(f: RichObjectParameter): boolean {
  return f['preview-available'] === 'yes' && (f.mimetype?.startsWith('image/') ?? false)
}

export interface PictureGrid {
  /** The pictures shown as tiles, in the order they were sent */
  tiles: RichObjectParameter[]
  /** Of three tiles, the third goes across the full width */
  wide: boolean
  /** Pictures not shown (on the last tile as "+N"); clicking it opens the first of them */
  more: number
  /** The first picture not shown, which "+N" opens */
  next?: RichObjectParameter
  /** The message's other files, as cards and players under the grid */
  rest: RichObjectParameter[]
}

/**
 * How a message's files show as a grid of pictures: only for several files sent together (`grouped`) with
 * a picture among them, and the grid chosen; otherwise null (each a card, or one picture large, as before).
 * A single picture among other files is a grid of one, which shows large like a picture sent alone.
 */
export function pictureGrid(
  files: RichObjectParameter[],
  grouped: boolean,
  choice: GroupedPictures
): PictureGrid | null {
  if (!grouped || choice !== 'grid') return null
  const pictures = files.filter(isPicture)
  if (!pictures.length) return null
  const tiles = pictures.slice(0, GRID_MAX)
  return {
    tiles,
    wide: tiles.length === 3,
    more: pictures.length - tiles.length,
    next: pictures[GRID_MAX],
    rest: files.filter((f) => !isPicture(f))
  }
}

/** The size of preview asked of the server for a tile: sharp on a Retina screen, also zoomed in */
export function tilePreviewSize(wide: boolean): number {
  return wide ? 2048 : 1024
}
