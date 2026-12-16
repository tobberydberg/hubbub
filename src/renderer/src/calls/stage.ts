// What the call's stage shows (the large part of the call view), and what goes among the people instead.
// Without a pin: the newest screen someone else shares (yours only when nobody else shares), or the whiteboard
// (with a screen shared too, whichever you switched to), or the speaker. A pin (right-click a person, a shared
// screen or the whiteboard: "Pin to the stage") holds one of them there instead, only for you, until you
// unpin it or it's gone. The screens not on the stage are tiles among the people, so each can be seen and
// pinned; so is the whiteboard while a person is pinned over it.

/** The whiteboard's key, for pinning it */
export const BOARD = 'board'

export interface StageInput {
  /** What you pinned: a person (their session), a screen (its stream key) or BOARD; null: nothing */
  pinned: string | null
  /** The screens shared: others' newest first, then your own */
  screens: string[]
  board: boolean
  /** With a whiteboard and a screen both there and nothing pinned, which one you switched to */
  stageShows: 'board' | 'screen'
  /** The others in the call, by session */
  people: string[]
}

export interface StagePick {
  /** The pin that holds; null when there's none, or what was pinned has gone */
  pin: string | null
  /** The screen on the stage, or (with the whiteboard there) the one its switch offers */
  screen: string | null
  /** The whiteboard is on the stage */
  board: boolean
  /** The person pinned to the stage */
  person: string | null
  /** The screens shown as tiles among the people */
  screenTiles: string[]
  /** The whiteboard as a tile among the people */
  boardTile: boolean
}

/** Whether a pin still points at something in the call */
export function pinHolds(s: Pick<StageInput, 'pinned' | 'screens' | 'board' | 'people'>): boolean {
  const { pinned } = s
  if (!pinned) return false
  if (pinned === BOARD) return s.board
  return s.screens.includes(pinned) || s.people.includes(pinned)
}

export function pickStage(s: StageInput): StagePick {
  const pin = pinHolds(s) ? s.pinned : null
  const pinnedScreen = pin && s.screens.includes(pin) ? pin : null
  const person = pin && pin !== BOARD && !pinnedScreen ? pin : null
  const screen = person ? null : (pinnedScreen ?? s.screens[0] ?? null)
  const board =
    s.board && !person && (pin === BOARD || (!pinnedScreen && (!screen || s.stageShows === 'board')))
  return {
    pin,
    screen,
    board,
    person,
    screenTiles: s.screens.filter((k) => k !== screen),
    boardTile: s.board && !!person
  }
}
