// How messages look in a conversation (Settings → Appearance): the usual layout, with everyone on the left
// as in Mattermost, or Teams' with your own messages on the right; and optionally a box around each
// message, in one of a few colour sets that each have a colour for your boxes and one for others'.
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
