import MarkdownIt from 'markdown-it'
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs'
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs'
import type Token from 'markdown-it/lib/token.mjs'
import markPlugin from 'markdown-it-mark'
import type { Node as PMNode } from '@tiptap/pm/model'
import { defaultMarkdownSerializer, MarkdownSerializer } from 'prosemirror-markdown'

// Markdown in and out of a note's document, written the way Nextcloud Text reads and writes it: Markdown
// becomes HTML (markdown-it, with task lists, underline as __, highlight as ==, the kind of line break and
// rule written, and syntax characters kept as written), which the editor reads; the document becomes
// Markdown again with prosemirror-markdown. A note saved by Hubbub reads the same in Text, and back.

/** Task list items: "- [ ] …" and "- [x] …" in a bullet list */
function taskLists(md: MarkdownIt): void {
  const TASK = /^\[([ xX])\](?:[ \t\u00a0]|$)/
  md.core.ruler.after('inline', 'task_lists', (state: StateCore) => {
    const tokens = state.tokens
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i]
      if (inline.type !== 'inline' || tokens[i - 1].type !== 'paragraph_open') continue
      const item = tokens[i - 2]
      if (item.type !== 'list_item_open') continue
      const match = TASK.exec(inline.content)
      if (!match) continue
      // The list it's in: a bullet list (ordered ones keep the text)
      let list = -1
      for (let j = i - 3; j >= 0; j--)
        if (tokens[j].level === item.level - 1 && tokens[j].nesting === 1) {
          list = j
          break
        }
      if (list < 0 || tokens[list].type !== 'bullet_list_open') continue
      tokens[list].attrSet('class', 'contains-task-list')
      item.attrSet('class', 'task-list-item')
      const first = inline.children?.[0]
      if (first?.type === 'text') first.content = first.content.slice(match[0].length)
      inline.content = inline.content.slice(match[0].length)
      const box = new state.Token('task_checkbox', 'input', 0)
      box.meta = { checked: match[1] !== ' ' }
      inline.children?.unshift(box)
    }
    return false
  })
  md.renderer.rules.task_checkbox = (tokens, idx) =>
    `<input type="checkbox"${tokens[idx].meta?.checked ? ' checked' : ''} disabled>`
}

/** __text__ is underlined (as in Text), **text** strong */
function underline(md: MarkdownIt): void {
  md.inline.ruler2.after('emphasis', 'underline', (state: StateInline) => {
    for (const token of state.tokens) {
      if (token.markup !== '__') continue
      if (token.type === 'strong_open') Object.assign(token, { type: 'u_open', tag: 'u' })
      else if (token.type === 'strong_close') Object.assign(token, { type: 'u_close', tag: 'u' })
    }
    return false
  })
}

/** How a line break was written (two spaces, a backslash or <br>), kept for writing it back the same */
function lineBreaks(md: MarkdownIt): void {
  const withSyntax = (name: string, syntax: string): void => {
    // markdown-it's own rule, wrapped
    const rules = (md.inline.ruler as unknown as { __rules__: { name: string; fn: unknown }[] }).__rules__
    const rule = rules.find((r) => r.name === name)
    if (!rule) return
    const original = rule.fn as (state: StateInline, silent: boolean) => boolean
    md.inline.ruler.at(name, (state: StateInline, silent: boolean) => {
      const done = original(state, silent)
      const last = state.tokens[state.tokens.length - 1]
      if (done && last?.type === 'hardbreak' && !last.attrGet('syntax')) last.attrSet('syntax', syntax)
      return done
    })
  }
  withSyntax('newline', '  ')
  withSyntax('escape', '\\')
  md.inline.ruler.after('html_inline', 'html_breaks', (state: StateInline, silent: boolean) => {
    const found = /^<br\s*\/?>/i.exec(state.src.slice(state.pos))
    if (!found) return false
    if (!silent) state.push('hardbreak', 'br', 0).attrSet('syntax', 'html')
    state.pos += found[0].length
    return true
  })
  md.renderer.rules.hardbreak = (tokens, idx) => `<br data-syntax="${tokens[idx].attrGet('syntax') ?? '  '}">`
}

/**
 * Syntax characters written as text (a `*` that isn't emphasis, `[`, a backslash) are marked to be
 * written back as they are, not escaped
 */
function keepSyntax(md: MarkdownIt): void {
  const SYNTAX = /(\n([#\-*+>]))|([`*\\~[\]]+)/
  md.core.ruler.before('text_join', 'keep_syntax', (state: StateCore) => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue
      const out: Token[] = []
      for (const token of block.children) {
        let rest = token
        while (rest.type === 'text') {
          const m = SYNTAX.exec(rest.content)
          if (!m) break
          const start = m[2] ? m.index + 1 : m.index
          const end = start + (m[2] ?? m[3]).length
          const part = (content: string): Token => Object.assign(new state.Token('text', '', 0), { content })
          const open = new state.Token('keep_md_open', 'span', 1)
          open.attrSet('class', 'keep-md')
          out.push(part(rest.content.slice(0, start)), open, part(rest.content.slice(start, end)))
          out.push(new state.Token('keep_md_close', 'span', -1))
          rest = part(rest.content.slice(end))
        }
        out.push(rest)
      }
      block.children = out
    }
    return false
  })
}

const markdownit = new MarkdownIt('commonmark', { html: false, breaks: false })
  .enable('strikethrough')
  .enable('table')
  .use(taskLists)
  .use(underline)
  .use(lineBreaks)
  .use(keepSyntax)
  .use(markPlugin)

markdownit.renderer.rules.hr = (tokens, idx) =>
  `<hr data-markup="${markdownit.utils.escapeHtml(tokens[idx].markup || '---')}">\n`
markdownit.renderer.rules.bullet_list_open = (tokens, idx, options, _env, self) => {
  tokens[idx].attrSet('data-bullet', tokens[idx].markup)
  return self.renderToken(tokens, idx, options)
}

/** A note's Markdown as the HTML the editor reads it from */
export const markdownToHtml = (markdown: string): string => markdownit.render(markdown)

/**
 * What in a note Hubbub's editor can't show (and Nextcloud Text can): tables, images, callouts, details,
 * math, footnotes, front matter, reference links, mentions, previews. null when there's nothing.
 */
export function unsupportedMarkdown(markdown: string): string | null {
  const tokens = markdownit.parse(markdown, {})
  const inline = tokens.flatMap((t) => t.children ?? [])
  if (tokens.some((t) => t.type === 'table_open')) return 'a table'
  if (inline.some((t) => t.type === 'image')) return 'an image'
  const checks: [RegExp, string][] = [
    [/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, 'front matter'],
    [/^[ \t]*:::/m, 'a callout'],
    [/<details[\s>]/i, 'details'],
    [/\$\$|(^|[^\\$\w])\$[^\s$][^$\n]*(?<![\s\\])\$(?![\w$])/m, 'math'],
    [/\[\^[^\]]*\]/, 'a footnote'],
    [/\[\[[^\]]+\]\]/, 'a wiki link'],
    [/^[ \t]{0,3}\[[^\]]+\]:[ \t]/m, 'a reference link'],
    [/\]\([^)]*\s+\(preview\)\)|mention:\/\//, 'a link preview or mention']
  ]
  return checks.find(([re]) => re.test(markdown))?.[1] ?? null
}

// Back to Markdown

const listBullet = (node: PMNode): string => `${(node.attrs.bullet as string) || '-'} `

const serializer = new MarkdownSerializer(
  {
    doc: (state, node) => state.renderContent(node),
    text: defaultMarkdownSerializer.nodes.text,
    paragraph: defaultMarkdownSerializer.nodes.paragraph,
    heading: defaultMarkdownSerializer.nodes.heading,
    blockquote: defaultMarkdownSerializer.nodes.blockquote,
    listItem: (state, node) => state.renderContent(node),
    bulletList: (state, node) => state.renderList(node, '  ', () => listBullet(node)),
    taskList: (state, node) => state.renderList(node, '  ', () => listBullet(node)),
    taskItem: (state, node) => {
      state.write(`[${node.attrs.checked ? 'x' : ' '}] `)
      state.renderContent(node)
    },
    orderedList: (state, node) => {
      const start = (node.attrs.start as number) ?? 1
      const width = String(start + node.childCount - 1).length
      const space = state.repeat(' ', width + 2)
      state.renderList(node, space, (i) => {
        const n = String(start + i)
        return `${state.repeat(' ', width - n.length)}${n}. `
      })
    },
    codeBlock: (state, node) => {
      const ticks = node.textContent.match(/`{3,}/gm)
      const fence = ticks ? `${ticks.sort().slice(-1)[0]}\`` : '```'
      const language = node.attrs.language !== 'plaintext' ? ((node.attrs.language as string) ?? '') : ''
      state.write(`${fence}${language}\n`)
      state.text(node.textContent, false)
      state.ensureNewLine()
      state.write(fence)
      state.closeBlock(node)
    },
    horizontalRule: (state, node) => {
      state.write((node.attrs.markup as string) || '---')
      state.closeBlock(node)
    },
    hardBreak: (state, node, parent, index) => {
      for (let i = index + 1; i < parent.childCount; i++)
        if (parent.child(i).type !== node.type) {
          if (node.attrs.syntax === 'html') state.write('<br />')
          else {
            state.write(node.attrs.syntax as string)
            if (!parent.child(i).text?.startsWith('\n')) state.write('\n')
          }
          return
        }
    }
  },
  {
    em: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    strong: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    underline: { open: '__', close: '__', mixable: true, expelEnclosingWhitespace: true },
    highlight: { open: '==', close: '==', mixable: true, expelEnclosingWhitespace: true },
    code: defaultMarkdownSerializer.marks.code,
    link: defaultMarkdownSerializer.marks.link,
    'keep-syntax': { open: '', close: '', mixable: true, escape: false, expelEnclosingWhitespace: true }
  }
)

/** A note's document as Markdown */
export const docToMarkdown = (doc: PMNode): string => serializer.serialize(doc, { tightLists: true })
