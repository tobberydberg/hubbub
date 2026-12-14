// The incoming call window (see IncomingCallWindow): when it shows instead of the popup in Hubbub's window,
// what its header says, how tall it is, and where it opens.

import { create } from 'zustand'
import { defaultMiniPosition } from './mini'

/** The window's width; its height follows its calls (incomingWindowHeight) */
export const INCOMING_WIDTH = 360
/** Its border, header, one call with its big buttons, and each call of several; more than MAX_SHOWN scroll */
const BORDER = 2
const HEAD = 32
const ONE = 112
const ROW = 56
const MAX_SHOWN = 4
/** The Reminders window's header, which stays in sight when the call window has to go over it */
const REMINDERS_HEAD = 44
const GAP = 8
const EDGE = 24

/** Whether the window is open, so the popup in Hubbub's window keeps out of the way meanwhile */
export const useIncomingWindow = create<{ open: boolean }>(() => ({ open: false }))

/**
 * Whether ringing calls show in the window over other apps: when Settings → Notifications says so and
 * Hubbub's main window isn't in front (hidden, minimised, behind another app, or the call's own window has
 * the focus). With Hubbub in front they show in its popup. Closed by hand, it stays away until a new call.
 */
export function incomingWindowWanted(s: {
  style: 'window' | 'notification'
  ringing: number
  mainFocused: boolean
  closedByHand: boolean
}): boolean {
  // Anything stored other than 'notification' is the default, the window
  return s.style !== 'notification' && s.ringing > 0 && !s.mainFocused && !s.closedByHand
}

/**
 * What the window's header says: someone is calling you (one call, from a one-to-one conversation), a call
 * started in a channel, or how many calls ring
 */
export function incomingHead(count: number, direct: boolean): 'incoming' | 'started' | 'count' {
  if (count > 1) return 'count'
  return direct ? 'incoming' : 'started'
}

/** As tall as its calls: one with big buttons, several in rows */
export function incomingWindowHeight(count: number): number {
  return BORDER + HEAD + (count <= 1 ? ONE : Math.min(count, MAX_SHOWN) * ROW)
}

type Rect = { x: number; y: number; width: number; height: number }

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Where the window opens: where it was last put, else the top right corner of the screen. The Reminders
 * window starts in that corner too: when it's there, the call goes below it if it fits on the screen,
 * else over it (the call window floats above it) below its header, so you still see there are reminders.
 */
export function incomingWindowPosition(
  screen: { availLeft: number; availTop: number; availWidth: number; availHeight: number },
  saved: { x: number; y: number } | null,
  reminders: Rect | null,
  height: number
): { x: number; y: number } {
  if (saved) return saved
  const corner = { x: defaultMiniPosition(screen, INCOMING_WIDTH, height).x, y: screen.availTop + EDGE }
  if (!reminders || !overlaps({ ...corner, width: INCOMING_WIDTH, height }, reminders)) return corner
  const below = reminders.y + reminders.height + GAP
  if (below + height <= screen.availTop + screen.availHeight) return { x: corner.x, y: below }
  return { x: corner.x, y: reminders.y + REMINDERS_HEAD }
}
