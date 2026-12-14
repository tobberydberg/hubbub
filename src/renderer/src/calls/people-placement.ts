// Where the people go while something is on the call's stage (a shared screen, a whiteboard or the
// speaker): in a row below it, in a column beside it, only whoever is speaking in a small floating box, or
// nowhere (the stage alone, with a line saying who is speaking). Chosen in the call's top bar, remembered.

export type PeoplePlacement = 'below' | 'side' | 'speaker' | 'hidden'

/** In the order the menu lists them */
export const PEOPLE_PLACEMENTS: PeoplePlacement[] = ['below', 'side', 'speaker', 'hidden']

/** How long someone has to talk before the speaker box turns to them, so a short "mm" doesn't */
export const SPEAKER_SETTLE_MS = 1500

interface Talker {
  id: string
  self?: boolean
  speaking: boolean
  /** When they last started talking */
  lastSpokeAt: number
}

/** Whoever is talking, else whoever talked last, else whoever joined first (the tiles' own order); never you */
function topTalker<T extends Talker>(tiles: T[]): T | null {
  const others = tiles.filter((t) => !t.self)
  return (
    [...others].sort((a, b) => Number(b.speaking) - Number(a.speaking) || b.lastSpokeAt - a.lastSpokeAt)[0] ??
    null
  )
}

/**
 * Whom the speaker box shows: whom it shows now (`shownId`), until someone else has been talking for
 * SPEAKER_SETTLE_MS; at first, or when that person left, whoever talks or talked last. Null with nobody
 * else in the call.
 */
export function boxSpeaker<T extends Talker>(tiles: T[], shownId: string | null, now: number): T | null {
  const top = topTalker(tiles)
  const shown = tiles.find((t) => !t.self && t.id === shownId)
  if (!shown || !top || top.id === shown.id) return top
  return top.speaking && now - top.lastSpokeAt >= SPEAKER_SETTLE_MS ? top : shown
}

/** In how many milliseconds the box may turn to someone talking now; null when nobody is waiting for it */
export function settlesIn(tiles: Talker[], shownId: string | null, now: number): number | null {
  const top = topTalker(tiles)
  if (!top || !top.speaking || top.id === shownId) return null
  const left = SPEAKER_SETTLE_MS - (now - top.lastSpokeAt)
  return left > 0 ? left : null
}

/**
 * Whether the speaker box shows: when it's chosen and a screen or a whiteboard is on the stage. With the
 * speaker on the stage it would show the same person again, so the choice works as Hidden there.
 */
export function speakerBoxShown(
  placement: PeoplePlacement,
  staged: boolean,
  speakerOnStage: boolean
): boolean {
  return placement === 'speaker' && staged && !speakerOnStage
}
