// Mentions in the message box show the person's name ("@Jane Doe"), as in Talk on the web and Mattermost.
// Talk needs their user id ("@jane", '@"jane doe"'), so the box remembers which names were picked from the
// suggestions and the text is turned into ids when it's sent. A name typed by hand stays plain text.

export interface DraftMention {
  /** What the box shows after the "@": the name */
  label: string
  /** What Talk gets instead of "@label" */
  token: string
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * What to put in the box for a mention: "@Name", or the id itself when another mention in the same box
 * already uses that name for someone else (two people with the same name)
 */
export function mentionText(
  mentions: DraftMention[],
  label: string,
  token: string
): { text: string; mentions: DraftMention[] } {
  const clash = mentions.find((m) => m.label === label)
  if (!label.trim() || (clash && clash.token !== token)) return { text: token, mentions }
  return { text: `@${label}`, mentions: clash ? mentions : [...mentions, { label, token }] }
}

/** The text with every picked "@Name" turned into the mention Talk understands */
export function withMentionIds(text: string, mentions: DraftMention[]): string {
  if (!mentions.length) return text
  const byLabel = new Map(mentions.map((m) => [m.label, m.token]))
  // Longest names first, so "@Jane Doe" isn't taken for "@Jane"; one pass, so nothing is replaced twice
  const labels = [...byLabel.keys()].sort((a, b) => b.length - a.length).map(escape)
  const pattern = new RegExp(`@(${labels.join('|')})(?![\\p{L}\\p{N}_])`, 'gu')
  return text.replace(pattern, (whole, label: string) => byLabel.get(label) ?? whole)
}

/** The mentions still in the text (the rest were deleted), so they aren't kept for ever */
export function mentionsIn(text: string, mentions: DraftMention[]): DraftMention[] {
  return mentions.filter((m) => text.includes(`@${m.label}`))
}
