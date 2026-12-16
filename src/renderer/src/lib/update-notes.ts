// A version's notes (plain text from the main process, see main/release-notes.ts) in lines to draw: bullets
// with their depth, so a long one wraps under its own text, and the short lines that stand alone after a
// gap, which are the notes' headings ("What's new", "Mail").

export interface NoteLine {
  text: string
  /** 0 for the outermost list */
  depth: number
  /** "•" or "1." */
  marker?: string
  heading?: boolean
}

const HEADING_MAX = 60

export function noteLines(text: string): NoteLine[] {
  const lines = text.split('\n')
  return lines.map((line, i) => {
    const [, indent, marker, rest] = /^( *)(?:(•|\d+\.) )?(.*)$/.exec(line)!
    const depth = Math.floor(indent.length / 2)
    if (marker) return { text: rest, depth, marker }
    const alone = i === 0 || lines[i - 1].trim() === ''
    const heading =
      alone &&
      i < lines.length - 1 &&
      rest.length > 0 &&
      rest.length <= HEADING_MAX &&
      !/[.,:;!?…)]$/.test(rest)
    return heading ? { text: rest, depth, heading } : { text: rest, depth }
  })
}
