// How messages look in a conversation (Settings → Appearance): Standard, Teams' layout with your own
// messages on the right ('teams'), or Newsgroup, everyone on the left as in Mattermost ('standard', the
// name it had when it was the usual one); and optionally a box around each message, in one of a few colour sets that each have a colour for your boxes and one for others'.
// The colours themselves are in app.css (".chat-bubbles.bubble-…"), for light and dark themes.

export type ChatLayout = 'standard' | 'teams'
export type BubbleTheme = 'blue' | 'neutral' | 'accent' | 'purple' | 'green' | 'contrast'

/** The colour sets, in the order Settings shows them; their names are settings:bubbles.<id> */
export const BUBBLE_THEMES: BubbleTheme[] = ['blue', 'neutral', 'accent', 'purple', 'green', 'contrast']

/** The classes on a message list for these choices */
export function chatStyleClass(layout: ChatLayout, bubbles: boolean, theme: BubbleTheme): string {
  return [layout === 'teams' && 'chat-teams', bubbles && `chat-bubbles bubble-${theme}`]
    .filter(Boolean)
    .join(' ')
}

/**
 * Teams style: where the actions on someone else's message start (from the message's left edge, in pixels).
 * At its right end, as on your own; on a message narrower than they are, never over the sender's name
 * (`nameEnd`, where the name and what's beside it end), so past the message's end, and never left of it.
 */
export function actionsLeft(contentWidth: number, actionsWidth: number, nameEnd: number): number {
  const gap = nameEnd > 0 ? 8 : 0
  return Math.max(contentWidth - actionsWidth, nameEnd > 0 ? nameEnd + gap : 0)
}
