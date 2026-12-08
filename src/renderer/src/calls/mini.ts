// The mini call window (see CallMini): when it shows, whom it shows, and where it opens.

import type { CallParticipant } from '@renderer/store/call'

/** What the windows of the call are doing, as the renderer sees it */
export interface Surfaces {
  /** Settings → Chat and calls → Mini window */
  enabled: boolean
  inCall: boolean
  /** Hubbub's main window has the focus */
  mainFocused: boolean
  /** The call is in its own window */
  poppedOut: boolean
  /** That window is on screen: not minimised, hidden or (macOS) wholly covered */
  popoutShown: boolean
  popoutFocused: boolean
  /** It was closed by hand (Cmd/Ctrl+W) and stays away until Hubbub has the focus again */
  dismissed: boolean
}

/**
 * Whether the mini window shows: in a call, while Hubbub's window with the call isn't in front (hidden,
 * minimised, or another app has the focus). Never while the call is popped out and that window is on
 * screen: it is the call's small window already.
 */
export function miniWanted(s: Surfaces): boolean {
  // Clicking the mini window's buttons takes the focus from the others, which keeps it there
  if (!s.enabled || !s.inCall || s.dismissed) return false
  if (s.poppedOut) return !s.popoutShown && !s.popoutFocused
  return !s.mainFocused
}

/**
 * Whom the mini window shows: whoever is talking, else whoever talked last, else whoever joined first;
 * null when nobody else is in the call (it shows you).
 */
export function miniSpeaker(participants: CallParticipant[]): CallParticipant | null {
  const sorted = [...participants].sort(
    (a, b) =>
      Number(b.speaking) - Number(a.speaking) || b.lastSpokeAt - a.lastSpokeAt || a.joinedAt - b.joinedAt
  )
  return sorted[0] ?? null
}

/** Where the mini window opens the first time: the bottom right corner of the screen, clear of its edge */
export function defaultMiniPosition(
  screen: { availLeft: number; availTop: number; availWidth: number; availHeight: number },
  width: number,
  height: number
): { x: number; y: number } {
  return {
    x: Math.round(screen.availLeft + screen.availWidth - width - 24),
    y: Math.round(screen.availTop + screen.availHeight - height - 24)
  }
}

/** The mini window's size; the main process opens it so (MINI_WIDTH and MINI_HEIGHT in main/calls.ts) */
export const MINI_WIDTH = 320
export const MINI_HEIGHT = 228
