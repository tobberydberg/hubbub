import {
  combineTransactionSteps,
  Extension,
  findChildrenInRange,
  getChangedRanges,
  Mark,
  mergeAttributes,
  Node,
  type AnyExtension,
  type NodeViewRenderer
} from '@tiptap/core'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import Blockquote from '@tiptap/extension-blockquote'
import Bold from '@tiptap/extension-bold'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import Document from '@tiptap/extension-document'
import HardBreak from '@tiptap/extension-hard-break'
import Heading from '@tiptap/extension-heading'
import Highlight from '@tiptap/extension-highlight'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import Image from '@tiptap/extension-image'
import Italic from '@tiptap/extension-italic'
import Link from '@tiptap/extension-link'
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list'
import Paragraph from '@tiptap/extension-paragraph'
import Strike from '@tiptap/extension-strike'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'

// The document Hubbub writes notes in, the same as Nextcloud Text's: the same kinds of blocks and marks,
// with the same names and the same attributes (and defaults), so a note written together in Hubbub and in
// Text is one shared document (Yjs keeps each element by its name and attributes). Text knows a few more
// (details, math, footnotes, comments, mentions, link previews); a note with any of those is left to
// Text's own editor (see lib/collab/ydoc: unknownParts), as Hubbub's would drop them.

/** Text sets the writing direction on these as you type (and Hubbub keeps it) */
const DIRECTED = [
  'blockquote',
  'callout',
  'heading',
  'listItem',
  'paragraph',
  'tableCell',
  'tableHeader',
  'taskItem'
]

// The first letter with a direction decides: Hebrew, Arabic and the like right to left, others left to right
const RTL = '\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC'
const LTR =
  'A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02B8\u0300-\u0590\u0800-\u1FFF\u200E\u2C00-\uFB1C\uFE00-\uFE6F\uFEFD-\uFFFF'
// Ranges of letters, combining marks among them
/* eslint-disable no-misleading-character-class */
const FIRST_RTL = new RegExp(`^[^${LTR}]*[${RTL}]`)
const FIRST_LTR = new RegExp(`^[^${RTL}]*[${LTR}]`)
/* eslint-enable no-misleading-character-class */

export const textDirection = (text: string): 'ltr' | 'rtl' | null =>
  !text ? null : FIRST_RTL.test(text) ? 'rtl' : FIRST_LTR.test(text) ? 'ltr' : null

const Direction = Extension.create({
  name: 'textDirection',
  addGlobalAttributes() {
    return [
      {
        types: DIRECTED,
        attributes: {
          dir: {
            default: null,
            parseHTML: (el) => el.getAttribute('dir') || null,
            renderHTML: (attrs) => (attrs.dir ? { dir: attrs.dir } : {})
          }
        }
      }
    ]
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('textDirection'),
        // As Text does: what's written (not what others wrote, nor a Markdown shortcut) gets its direction
        appendTransaction: (transactions, oldState, newState) => {
          const rules = newState.plugins.find((p) => (p.spec as { isInputRules?: boolean }).isInputRules)
          if (
            !transactions.some((tr) => tr.docChanged) ||
            transactions.some(
              (tr) => tr.getMeta('y-sync$') || tr.getMeta('composition') || (rules && tr.getMeta(rules))
            )
          )
            return null
          const tr = newState.tr
          const marks = tr.storedMarks
          let changed = false
          for (const { newRange } of getChangedRanges(
            combineTransactionSteps(oldState.doc, [...transactions])
          )) {
            for (const { node, pos } of findChildrenInRange(newState.doc, newRange, (n) =>
              DIRECTED.includes(n.type.name)
            )) {
              if (node.attrs.dir !== null && node.textContent.length > 0) continue
              const dir = textDirection(node.textContent)
              if (node.attrs.dir === dir) continue
              tr.setNodeAttribute(pos, 'dir', dir)
              changed = true
            }
          }
          if (changed && marks) for (const m of marks) tr.addStoredMark(m)
          return changed ? tr : null
        }
      })
    ]
  }
})

/** Markdown syntax written as text (a lone `*`, `[`, a `#` starting a line), kept as it was written */
const KeepSyntax = Mark.create({
  name: 'keep-syntax',
  parseHTML: () => [{ tag: 'span.keep-md' }],
  renderHTML: () => ['span', { class: 'keep-md' }, 0],
  // As in Text: only a single character keeps it (what's written over is written as Markdown again)
  onUpdate() {
    const { state, view } = this.editor
    const tr = state.tr
    state.doc.descendants((node, pos) => {
      if (node.marks.some((m) => m.type === this.type) && (!node.isText || node.text?.length !== 1))
        tr.removeMark(pos, pos + node.nodeSize, this.type)
    })
    if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  }
})

/** A list's attributes in Text: that it's a list, and the bullet it's written with */
const listAttributes = {
  isList: { default: true, rendered: false },
  bullet: {
    default: '-',
    rendered: false,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-bullet')
  }
}

// Tables as Text has them: a head row of header cells (text only, as Markdown's are), then rows of cells
// that hold blocks (Markdown's multi-line cells), and maybe a caption first

/** Cells copied from an editor keep what they are, even in the first row */
const fromEditor = (el: HTMLElement): boolean => !!el.closest('table[data-pm-slice]')

const TableCaption = Node.create({
  name: 'tableCaption',
  content: 'inline*',
  allowGapCursor: false,
  addAttributes: () => ({}),
  renderHTML: () => ['caption', 0],
  parseHTML: () => [{ tag: 'table caption', priority: 90 }]
})

const NoteTableCell = TableCell.extend({
  content: 'block+',
  parseHTML: () => [
    { tag: 'td', preserveWhitespace: true },
    { tag: 'th', preserveWhitespace: true },
    { tag: 'td', priority: 90, preserveWhitespace: true, getAttrs: (el) => (fromEditor(el) ? null : false) },
    { tag: 'table thead ~ tbody th', priority: 70, preserveWhitespace: true },
    { tag: 'table thead ~ tbody td', priority: 70, preserveWhitespace: true }
  ]
})

const NoteTableHeader = TableHeader.extend({
  content: 'inline*',
  parseHTML: () => [
    { tag: 'table thead:empty ~ tbody :first-child th', priority: 80 },
    { tag: 'table thead:empty ~ tbody :first-child td', priority: 80 },
    { tag: 'table thead :first-child th', priority: 60 },
    { tag: 'table thead :first-child td', priority: 60 },
    { tag: 'table tbody :first-child th', priority: 60 },
    { tag: 'table tbody :first-child td', priority: 60 },
    { tag: 'table > :first-child > th', priority: 60 },
    { tag: 'table > :first-child > td', priority: 60 },
    // A header cell's paragraphs are its text
    { tag: 'p', context: 'tableHeader/', skip: true, priority: 60 }
  ]
})

const NoteTableRow = TableRow.extend({
  content: 'tableCell*',
  allowGapCursor: false,
  parseHTML: () => [
    { tag: 'tr', priority: 70 },
    {
      tag: 'tr',
      priority: 90,
      getAttrs: (el) => (fromEditor(el) && el.querySelector(':scope > td') ? null : false)
    }
  ]
})

const TableHeadRow = NoteTableRow.extend({
  name: 'tableHeadRow',
  content: 'tableHeader+',
  allowGapCursor: false,
  parseHTML: () => [
    { tag: 'table thead:empty ~ tbody tr:first-of-type', priority: 80 },
    { tag: 'table thead tr:first-of-type', priority: 80 },
    { tag: 'table:not(:has(> thead:not(:empty))) tbody tr:first-of-type', priority: 80 },
    { tag: 'table > tr:first-of-type', priority: 80 }
  ]
})

const NoteTable = Table.extend({
  content: 'tableCaption? tableHeadRow tableRow*',
  addExtensions: () => [TableCaption, NoteTableCell, NoteTableHeader, TableHeadRow, NoteTableRow],
  renderHTML: ({ HTMLAttributes }) => ['div', { class: 'table-wrapper' }, ['table', HTMLAttributes, 0]],
  addCommands() {
    return {
      ...this.parent?.(),
      // As Text makes one: a head row and two rows of three columns
      insertTable:
        () =>
        ({ tr, dispatch, editor }) => {
          const { schema } = editor
          const cells = (type: string): ProseMirrorNode[] =>
            [0, 1, 2].map((): ProseMirrorNode => schema.nodes[type].createAndFill()!)
          const table = schema.nodes.table.createChecked(null, [
            schema.nodes.tableHeadRow.createChecked(null, cells('tableHeader')),
            schema.nodes.tableRow.createChecked(null, cells('tableCell')),
            schema.nodes.tableRow.createChecked(null, cells('tableCell'))
          ])
          if (dispatch) {
            const offset = tr.selection.anchor + 1
            tr.replaceSelectionWith(table)
              .scrollIntoView()
              .setSelection(TextSelection.near(tr.doc.resolve(offset)))
          }
          return true
        }
    }
  }
})

/** Callouts (`::: info` … `:::`), by kind */
export const CALLOUTS = ['info', 'warn', 'error', 'success', 'question']

const Callout = Node.create({
  name: 'callout',
  content: 'paragraph+',
  group: 'block',
  defining: true,
  addAttributes: () => ({
    type: {
      default: 'info',
      rendered: false,
      parseHTML: (el) =>
        el.getAttribute('data-callout') ||
        CALLOUTS.find((type) => el.classList.contains(type)) ||
        (el.classList.contains('warning') && 'warn')
    }
  }),
  parseHTML: () => [{ tag: 'div.callout' }, { tag: 'p.callout', priority: 1001 }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'div',
    mergeAttributes(
      { class: `callout callout-${node.attrs.type as string}`, 'data-callout': node.attrs.type },
      HTMLAttributes
    ),
    0
  ]
})

/** Images: shown by `imageView` (an image of the note's, from the server), alone or within a line */
const isWikiLink = {
  default: false,
  parseHTML: (el: HTMLElement) => el.getAttribute('data-wiki-image') === 'true',
  renderHTML: (attrs: Record<string, unknown>) => (attrs.isWikiLink ? { 'data-wiki-image': 'true' } : {})
}

const imageNodes = (view?: NodeViewRenderer): AnyExtension[] => [
  // An image alone in its paragraph (written as a figure)
  Image.extend({
    selectable: false,
    addAttributes() {
      return { ...this.parent?.(), isWikiLink }
    },
    parseHTML: () => [
      { tag: 'figure img[src]:not([src^="data:"])' },
      { tag: 'figure img[src^="data:image/"]' }
    ],
    addNodeView: () => view ?? null
  }).configure({ allowBase64: true }),
  Image.extend({
    name: 'imageInline',
    priority: 99,
    selectable: false,
    addAttributes() {
      return { ...this.parent?.(), isWikiLink }
    },
    parseHTML: () => [{ tag: 'img[src]:not([src^="data:"])' }, { tag: 'img[src^="data:image/"]' }],
    addCommands: () => ({}),
    addInputRules: () => [],
    addNodeView: () => view ?? null
  }).configure({ inline: true, allowBase64: true })
]

export function noteExtensions(options: { imageView?: NodeViewRenderer } = {}): AnyExtension[] {
  return [
    Document.extend({ content: 'block+' }),
    Text,
    // Line breaks within a paragraph (Markdown's soft breaks) stay in its text
    Paragraph.extend({
      parseHTML() {
        return (this.parent?.() ?? []).map((rule) => ({ ...rule, preserveWhitespace: 'full' as const }))
      }
    }),
    HardBreak.extend({
      addAttributes() {
        return {
          syntax: {
            default: '  ',
            rendered: false,
            keepOnSplit: true,
            parseHTML: (el) => el.getAttribute('data-syntax') || '  '
          }
        }
      }
    }),
    Heading,
    Bold.extend({ name: 'strong' }),
    Italic.extend({ name: 'em' }),
    Strike,
    Underline,
    Highlight,
    // As in Text: code takes links and highlights, and other code (kept by Yjs as a mark that may overlap)
    Code.extend({ excludes: 'em strike strong underline' }),
    KeepSyntax,
    Link.extend({
      inclusive: false,
      addAttributes() {
        return {
          href: { default: null },
          title: { default: null },
          isWikiLink: { default: false, rendered: false },
          referenceLabel: { default: null, rendered: false },
          referenceType: { default: null, rendered: false }
        }
      },
      parseHTML() {
        return [
          {
            tag: 'a[href]',
            getAttrs: (dom) => ({ href: dom.getAttribute('href'), title: dom.getAttribute('title') })
          }
        ]
      }
    }).configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
    Blockquote,
    CodeBlock.extend({
      parseHTML() {
        return [
          {
            tag: 'pre',
            preserveWhitespace: 'full' as const,
            // Without the line break Markdown ends a code block with
            getContent: (node, schema) => {
              const text = (node.textContent ?? '').replace(/\n$/, '')
              return text ? Fragment.from(schema.text(text)) : Fragment.empty
            }
          }
        ]
      }
    }).configure({ defaultLanguage: 'plaintext' }),
    HorizontalRule.extend({
      addAttributes() {
        return {
          markup: {
            default: '---',
            parseHTML: (el) => el.getAttribute('data-markup') || '---',
            renderHTML: () => ({})
          }
        }
      }
    }),
    BulletList.extend({
      addAttributes() {
        return { ...this.parent?.(), ...listAttributes }
      }
    }),
    OrderedList.extend({
      addAttributes() {
        return { ...this.parent?.(), isList: listAttributes.isList }
      }
    }),
    ListItem,
    TaskList.extend({
      parseHTML: () => [{ priority: 100, tag: 'ul.contains-task-list' }],
      renderHTML: ({ HTMLAttributes }) => ['ul', { ...HTMLAttributes, class: 'contains-task-list' }, 0],
      addAttributes() {
        return { ...this.parent?.(), ...listAttributes }
      }
    }),
    TaskItem.extend({
      content: 'paragraph block*',
      addAttributes() {
        const attrs = { ...this.parent?.() }
        attrs.checked = {
          ...attrs.checked,
          parseHTML: (el: HTMLElement) =>
            !!el.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked
        }
        return attrs
      },
      parseHTML: () => [
        {
          priority: 101,
          tag: 'li',
          context: 'taskList/',
          getAttrs: (el) => (el.querySelector('input[type=checkbox]') ? {} : false)
        }
      ]
    }).configure({ nested: true }),
    NoteTable,
    Callout,
    ...imageNodes(options.imageView),
    Direction
  ]
}
