import MarkdownIt from 'markdown-it'
import type Renderer from 'markdown-it/lib/renderer.mjs'
import type StateCore from 'markdown-it/lib/rules_core/state_core.mjs'
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs'
import type Token from 'markdown-it/lib/token.mjs'
import containerPlugin from 'markdown-it-container'
import figuresPlugin from 'markdown-it-image-figures'
import markPlugin from 'markdown-it-mark'
import tablePlugin from 'markdown-it-multimd-table'
import type { Node as PMNode } from '@tiptap/pm/model'
import {
  defaultMarkdownSerializer,
  MarkdownSerializer,
  type MarkdownSerializerState
} from 'prosemirror-markdown'
import { CALLOUTS } from './schema'

// Markdown in and out of a note's document, written the way Nextcloud Text reads and writes it: Markdown
// becomes HTML (markdown-it, with task lists, underline as __, highlight as ==, the kind of line break and
// rule written, syntax characters kept as written, callouts, images alone in their paragraph as figures,
// and tables with cells over several lines), which the editor reads; the document becomes Markdown again
// with prosemirror-markdown. A note saved by Hubbub reads the same in Text, and back.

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

/** `::: info` … `:::` (and warn, error, success, question) */
function callouts(md: MarkdownIt): void {
  for (const type of CALLOUTS)
    md.use(containerPlugin, type, {
      render: (
        tokens: Token[],
        idx: number,
        options: Parameters<Renderer['renderToken']>[2],
        _env: unknown,
        self: Renderer
      ): string => {
        if (tokens[idx].nesting === 1) {
          tokens[idx].attrSet('data-callout', type)
          tokens[idx].attrJoin('class', `callout callout-${type}`)
        }
        return self.renderToken(tokens, idx, options)
      }
    })
}

const markdownit = new MarkdownIt('commonmark', { html: false, breaks: false })
  .enable('strikethrough')
  .enable('table')
  .use(taskLists)
  .use(underline)
  .use(lineBreaks)
  .use(callouts)
  .use(keepSyntax)
  .use(figuresPlugin)
  .use(markPlugin)
  .use(tablePlugin, { multiline: true, rowspan: false, multibody: false })

markdownit.renderer.rules.hr = (tokens, idx) =>
  `<hr data-markup="${markdownit.utils.escapeHtml(tokens[idx].markup || '---')}">\n`
markdownit.renderer.rules.bullet_list_open = (tokens, idx, options, _env, self) => {
  tokens[idx].attrSet('data-bullet', tokens[idx].markup)
  return self.renderToken(tokens, idx, options)
}

/** A note's Markdown as the HTML the editor reads it from */
export const markdownToHtml = (markdown: string): string => markdownit.render(markdown)

/**
 * What in a note Hubbub's editor can't show (and Nextcloud Text can): details, math, footnotes, front
 * matter, wiki links, reference links, mentions, previews. null when there's nothing.
 */
export function unsupportedMarkdown(markdown: string): string | null {
  const checks: [RegExp, string][] = [
    [/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, 'front matter'],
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

// A table as Text writes it: columns padded to one width, aligned as set, and a cell of several lines (or
// with a block that has to end its line) written over several, each but the last ending in a backslash

/** What a cell may hold and still be aligned center or right (else it's left, to read back the same) */
const ALIGNABLE = new Set(['text', 'paragraph', 'image'])
/** Blocks that can't share their line with a cell's next line */
const ONE_LINE_BLOCKS = new Set(['blockquote', 'bulletList', 'heading', 'orderedList', 'taskList'])

interface Cell {
  lines: string[]
  types: Set<string>
  align: string
}

function tableToMarkdown(state: MarkdownSerializerState, table: PMNode): void {
  const rows: { header: boolean; cells: Cell[]; height: number }[] = []
  const widths: number[] = []
  table.forEach((row) => {
    if (row.type.name === 'tableCaption') return
    const cells: Cell[] = []
    let height = 0
    row.forEach((cell, _offset, i) => {
      // Header cells hold text, written by themselves; others hold blocks
      const md = serializer.serialize(
        cell.inlineContent ? cell.type.schema.topNodeType.create(null, cell) : cell,
        { tightLists: true }
      )
      const types = new Set<string>()
      cell.descendants((d) => void types.add(d.type.name))
      const lines = md.split(/\r?\n/).map((line) => line.replace(/\|/g, '\\$&'))
      if (lines.length === 1 && [...types].some((t) => ONE_LINE_BLOCKS.has(t))) lines.push('')
      height = Math.max(height, lines.length)
      widths[i] = Math.max(widths[i] ?? 0, ...lines.map((l) => l.length))
      cells.push({ lines, types, align: (cell.attrs.align as string | null) ?? '' })
    })
    rows.push({ header: row.type.name === 'tableHeadRow', cells, height })
  })
  const head = rows.find((r) => r.header)
  if (!head) return
  // Each line of the row pads all the cell's lines again, as Text does (which, centered, pads them more)
  const pad = (cell: Cell, width: number, height: number): void => {
    while (cell.lines.length < height) cell.lines.push('')
    const align = [...cell.types].every((t) => ALIGNABLE.has(t)) ? cell.align : ''
    cell.lines = cell.lines.map((text) => {
      const space = Math.max(width - text.length, 0)
      return align === 'center'
        ? text.padStart(text.length + Math.floor(space / 2)).padEnd(text.length + Math.ceil(space / 2))
        : align === 'right'
          ? text.padStart(width)
          : text.padEnd(width)
    })
  }
  const write = (row: (typeof rows)[number]): void => {
    for (let line = 0; line < row.height; line++) {
      row.cells.forEach((cell, i) => pad(cell, widths[i], row.height))
      state.write(`| ${row.cells.map((cell) => cell.lines[line]).join(' | ')} |`)
      if (line < row.height - 1) state.write(' \\')
      state.write('\n')
    }
  }
  write(head)
  state.write('|')
  head.cells.forEach((cell, i) => {
    const w = widths[i] + 2
    state.write(
      cell.align === 'center'
        ? `:${'-'.repeat(w - 2)}:`
        : cell.align === 'right'
          ? `${'-'.repeat(w - 1)}:`
          : '-'.repeat(w)
    )
    state.write('|')
  })
  state.write('\n')
  for (const row of rows) if (!row.header) write(row)
  state.closeBlock(table)
}

/** An image as Text writes it: its own block, or within a line */
function image(state: MarkdownSerializerState, node: PMNode): void {
  if (node.attrs.isWikiLink) return state.write(`![[${node.attrs.src as string}]]`)
  const alt = (node.attrs.alt as string | null) ?? ''
  const title = node.attrs.title as string | null
  state.write(
    `![${state.esc(alt)}](${(node.attrs.src as string).replace(/[()]/g, '\\$&')}${
      title ? ` "${title.replace(/"/g, '\\"')}"` : ''
    })`
  )
}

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
    },
    table: tableToMarkdown,
    // Written by the table
    tableCaption: () => undefined,
    tableHeadRow: () => undefined,
    tableRow: () => undefined,
    tableCell: () => undefined,
    // Text only, so no block syntax at its start is escaped
    tableHeader: (state, node) => {
      state.renderInline(node, false)
      state.closeBlock(node)
    },
    callout: (state, node) => {
      state.write(`::: ${(node.attrs.type as string) || 'info'}\n`)
      state.renderContent(node)
      state.ensureNewLine()
      state.write(':::')
      state.closeBlock(node)
    },
    image: (state, node) => {
      image(state, node)
      state.closeBlock(node)
    },
    imageInline: (state, node, parent, index) =>
      node.attrs.isWikiLink
        ? image(state, node)
        : defaultMarkdownSerializer.nodes.image(state, node, parent, index)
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
