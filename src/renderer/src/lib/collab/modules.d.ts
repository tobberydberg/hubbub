declare module 'markdown-it-mark' {
  import type MarkdownIt from 'markdown-it'
  const mark: (md: MarkdownIt) => void
  export default mark
}

declare module 'markdown-it-container' {
  import type MarkdownIt from 'markdown-it'
  const container: (md: MarkdownIt, name: string, options?: Record<string, unknown>) => void
  export default container
}

declare module 'markdown-it-image-figures' {
  import type MarkdownIt from 'markdown-it'
  const figures: (md: MarkdownIt, options?: Record<string, unknown>) => void
  export default figures
}

declare module 'markdown-it-multimd-table' {
  import type MarkdownIt from 'markdown-it'
  const table: (md: MarkdownIt, options?: Record<string, unknown>) => void
  export default table
}
