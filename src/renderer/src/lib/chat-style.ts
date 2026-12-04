// How messages look in a conversation (Settings → Appearance): the usual layout, with everyone on the left
// as in Mattermost, or Teams' with your own messages on the right; and optionally a box around each
// message, in one of a few colour sets that each have a colour for your boxes and one for others'.
// The colours themselves are in app.css (".chat-bubbles.bubble-…"), for light and dark themes.

export type ChatLayout = 'standard' | 'teams'
export type BubbleTheme = 'blue' | 'neutral' | 'accent' | 'purple' | 'green' | 'contrast'

export const BUBBLE_THEMES: { id: BubbleTheme; label: string }[] = [
  { id: 'blue', label: 'Blue' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'accent', label: 'Accent' },
  { id: 'purple', label: 'Purple' },
  { id: 'green', label: 'Green' },
  { id: 'contrast', label: 'High contrast' }
]

/** The classes on a message list for these choices */
export function chatStyleClass(layout: ChatLayout, bubbles: boolean, theme: BubbleTheme): string {
  return [layout === 'teams' && 'chat-teams', bubbles && `chat-bubbles bubble-${theme}`]
    .filter(Boolean)
    .join(' ')
}
