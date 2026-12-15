import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Code,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link,
  List,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Quote,
  Redo2,
  RemoveFormatting,
  Smile,
  Strikethrough,
  Table,
  Underline,
  Undo2
} from 'lucide-react'
import {
  BLOCKS,
  FONTS,
  NO_COLOUR,
  SIZES,
  SWATCHES,
  blockOf,
  clearColour,
  editTable,
  fontIdOf,
  fontStack,
  legacySize,
  overflowing,
  tableHtml,
  type Block,
  type FontId,
  type TableEdit
} from '@renderer/lib/mail-format'
import { EmojiPopover } from '../common/EmojiPopover'
import { Menu, MenuItem, MenuSeparator, Popover, anchorFrom, type Anchor } from '../common/Menu'

// The formatting tools over the text of a message being written (MailComposer.tsx): undo, paragraph
// style, font and size, bold and the rest, colours, alignment, lists and indents, links, pictures, tables,
// a line and emoji. In a narrow composer the most used stay and the rest go under "⋯": how many fit is
// measured as the composer's width changes. A right-click in a table's cell adds or takes away rows and
// columns. What it writes is made fit to send in lib/mail-format.ts.

/** The tools, in the order they show; `rank`: which stay longest when there's no room (1 first) */
type ToolKey =
  | 'undo'
  | 'redo'
  | 'block'
  | 'font'
  | 'size'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'colour'
  | 'highlight'
  | 'align'
  | 'bullets'
  | 'numbers'
  | 'outdent'
  | 'indent'
  | 'quote'
  | 'link'
  | 'picture'
  | 'table'
  | 'line'
  | 'code'
  | 'emoji'
  | 'clear'

const ORDER: { key: ToolKey; rank: number; group: number }[] = [
  { key: 'undo', rank: 9, group: 0 },
  { key: 'redo', rank: 10, group: 0 },
  { key: 'block', rank: 1, group: 1 },
  { key: 'font', rank: 13, group: 1 },
  { key: 'size', rank: 14, group: 1 },
  { key: 'bold', rank: 2, group: 2 },
  { key: 'italic', rank: 3, group: 2 },
  { key: 'underline', rank: 4, group: 2 },
  { key: 'strike', rank: 15, group: 2 },
  { key: 'colour', rank: 5, group: 2 },
  { key: 'highlight', rank: 12, group: 2 },
  { key: 'align', rank: 16, group: 3 },
  { key: 'bullets', rank: 6, group: 3 },
  { key: 'numbers', rank: 11, group: 3 },
  { key: 'outdent', rank: 19, group: 3 },
  { key: 'indent', rank: 18, group: 3 },
  { key: 'quote', rank: 17, group: 3 },
  { key: 'link', rank: 7, group: 4 },
  { key: 'picture', rank: 8, group: 4 },
  { key: 'table', rank: 20, group: 4 },
  { key: 'line', rank: 22, group: 4 },
  { key: 'code', rank: 23, group: 4 },
  { key: 'emoji', rank: 21, group: 4 },
  { key: 'clear', rank: 24, group: 5 }
]

type Pop = 'block' | 'font' | 'size' | 'colour' | 'highlight' | 'align' | 'table' | 'emoji' | 'more' | 'cell'

/** Where the cursor is: what the tools show as chosen */
interface Here {
  block: Block
  font: FontId | null
  /** The font's name when it isn't one of ours (a quoted message's) */
  family: string
  size: number | null
  on: Set<string>
}

const STATES = [
  'bold',
  'italic',
  'underline',
  'strikeThrough',
  'insertUnorderedList',
  'insertOrderedList',
  'justifyCenter',
  'justifyRight'
]

const mod = (e: KeyboardEvent): boolean => e.metaKey || e.ctrlKey

export function FormatBar({
  editor,
  font,
  onChange,
  onLink,
  onPicture
}: {
  editor: React.RefObject<HTMLDivElement | null>
  /** The default font of new messages, shown where the text has none of its own */
  font: FontId
  onChange: () => void
  onLink: () => void
  onPicture: (file: File) => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const bar = useRef<HTMLDivElement>(null)
  const pictureInput = useRef<HTMLInputElement>(null)
  const [pop, setPop] = useState<{ kind: Pop; anchor: Anchor } | null>(null)
  const [here, setHere] = useState<Here>({ block: 'div', font, family: '', size: null, on: new Set() })
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [squeezed, setSqueezed] = useState(false)
  /** Where the cursor was in the text when a menu opened, to go back to */
  const range = useRef<Range | null>(null)
  /** The table cell right-clicked */
  const cell = useRef<HTMLTableCellElement | null>(null)
  /** Each tool's width once it was seen, and the separators' */
  const widths = useRef(new Map<string, number>())

  const doc = useCallback((): Document => editor.current?.ownerDocument ?? document, [editor])

  /** What the tools show, from where the cursor is now */
  const refresh = useCallback((): void => {
    const el = editor.current
    const d = doc()
    const sel = d.getSelection()
    if (!el || !sel?.rangeCount || !el.contains(sel.anchorNode)) return
    const node = sel.anchorNode
    const at = node?.nodeType === 1 ? (node as Element) : node?.parentElement
    if (!at) return
    const style = d.defaultView?.getComputedStyle(at)
    const family = style?.fontFamily ?? ''
    const on = new Set(STATES.filter((s) => d.queryCommandState(s)))
    setHere({
      block: blockOf(d.queryCommandValue('formatBlock')),
      font: fontIdOf(family),
      family: family.split(',')[0].replace(/["']/g, '').trim(),
      size: style ? Math.round(parseFloat(style.fontSize)) || null : null,
      on
    })
  }, [doc, editor])

  useEffect(() => {
    const d = doc()
    d.addEventListener('selectionchange', refresh)
    return () => d.removeEventListener('selectionchange', refresh)
  }, [doc, refresh])

  const keepRange = (): void => {
    const sel = doc().getSelection()
    if (sel?.rangeCount && editor.current?.contains(sel.anchorNode))
      range.current = sel.getRangeAt(0).cloneRange()
  }
  const backToText = (): void => {
    const el = editor.current
    if (!el) return
    el.focus()
    const sel = doc().getSelection()
    if (range.current && sel && el.contains(range.current.startContainer)) {
      sel.removeAllRanges()
      sel.addRange(range.current)
    }
  }

  /** A command of the browser's editor on the text where the cursor is */
  const run = (cmd: string, value?: string): void => {
    backToText()
    const d = doc()
    d.execCommand('styleWithCSS', false, 'false')
    d.execCommand(cmd, false, value)
    if (value === NO_COLOUR && editor.current) clearColour(editor.current)
    range.current = null
    onChange()
    refresh()
  }

  /**
   * A paragraph style. Out of a code block the browser would only put the line in a box inside the code,
   * so the code block itself becomes text again first
   */
  const setBlock = (b: Block): void => {
    backToText()
    const d = doc()
    const sel = d.getSelection()
    const node = sel?.anchorNode
    const pre = (node?.nodeType === 1 ? (node as Element) : node?.parentElement)?.closest('pre')
    if (b === 'pre' || !sel || !node || !pre || !editor.current?.contains(pre)) return run('formatBlock', b)
    const offset = sel.anchorOffset
    const div = d.createElement('div')
    div.append(...pre.childNodes)
    pre.replaceWith(div)
    const r = d.createRange()
    r.setStart(
      node,
      Math.min(offset, node.nodeType === 3 ? (node.textContent ?? '').length : node.childNodes.length)
    )
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
    range.current = null
    if (b !== 'div') run('formatBlock', b)
    else {
      onChange()
      refresh()
    }
  }

  /** Enter on the empty last line of a code block goes on below it, as text */
  const leaveCode = (): boolean => {
    const d = doc()
    const sel = d.getSelection()
    const node = sel?.anchorNode
    const pre = (node?.nodeType === 1 ? (node as Element) : node?.parentElement)?.closest('pre')
    if (!sel?.isCollapsed || !node || !pre || !editor.current?.contains(pre)) return false
    const rest = d.createRange()
    rest.setStart(node, sel.anchorOffset)
    rest.setEnd(pre, pre.childNodes.length)
    if (rest.toString() !== '' || !/(<br>|\n)(<br>)?$/.test(pre.innerHTML)) return false
    while (pre.lastChild?.nodeName === 'BR') pre.lastChild.remove()
    if (pre.lastChild?.nodeType === 3)
      pre.lastChild.textContent = (pre.lastChild.textContent ?? '').replace(/\n$/, '')
    const line = d.createElement('div')
    line.appendChild(d.createElement('br'))
    pre.after(line)
    const r = d.createRange()
    r.setStart(line, 0)
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
    onChange()
    refresh()
    return true
  }

  const open = (kind: Pop, anchor: Anchor): void => {
    keepRange()
    setPop({ kind, anchor })
  }
  const close = (): void => setPop(null)
  const choose = (fn: () => void) => (): void => {
    close()
    fn()
  }

  const onTable = (edit: TableEdit): void => {
    const at = cell.current
    close()
    if (!at || !editor.current?.contains(at)) return
    const next = editTable(at, edit)
    editor.current.focus()
    const sel = doc().getSelection()
    if (next && sel) {
      const r = doc().createRange()
      r.selectNodeContents(next)
      r.collapse(true)
      sel.removeAllRanges()
      sel.addRange(r)
    }
    onChange()
  }

  // Keys in the text: ⌘B, ⌘I, ⌘U, ⌘K, undo and redo, and ⌘⇧V for the text only (Ctrl elsewhere)
  useEffect(() => {
    const el = editor.current
    if (!el) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && !e.shiftKey && !mod(e) && !e.altKey && leaveCode()) e.preventDefault()
      if (!mod(e) || e.altKey) return
      const key = e.key.toLowerCase()
      const take = (fn: () => void): void => {
        e.preventDefault()
        fn()
      }
      if (!e.shiftKey && key === 'b') take(() => run('bold'))
      else if (!e.shiftKey && key === 'i') take(() => run('italic'))
      else if (!e.shiftKey && key === 'u') take(() => run('underline'))
      else if (!e.shiftKey && key === 'k') take(() => onLink())
      else if (!e.shiftKey && key === 'z') take(() => run('undo'))
      else if ((e.shiftKey && key === 'z') || (e.ctrlKey && !e.metaKey && key === 'y'))
        take(() => run('redo'))
      else if (e.shiftKey && key === 'v') take(() => void window.hubbub.app.pastePlain().then(onChange))
    }
    // A table's cell: rows and columns, not the usual menu
    const onMenu = (e: MouseEvent): void => {
      const td = (e.target as Element | null)?.closest?.('td, th')
      if (!td || !el.contains(td)) return
      e.preventDefault()
      cell.current = td as HTMLTableCellElement
      setPop({ kind: 'cell', anchor: { x: e.clientX, y: e.clientY } })
    }
    el.addEventListener('keydown', onKey)
    el.addEventListener('contextmenu', onMenu)
    return () => {
      el.removeEventListener('keydown', onKey)
      el.removeEventListener('contextmenu', onMenu)
    }
  })

  // As many tools as fit; the rest under ⋯
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const win = el.ownerDocument.defaultView ?? window
    const fit = (): void => {
      for (const child of el.querySelectorAll<HTMLElement>('[data-tool], [data-sep]')) {
        const key = child.dataset.tool ?? `sep${child.dataset.sep}`
        if (child.offsetWidth) widths.current.set(key, child.offsetWidth + 1)
      }
      const style = win.getComputedStyle(el)
      const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      if (room <= 0) return
      const tools = ORDER.map((o) => ({ key: o.key, rank: o.rank, width: widths.current.get(o.key) ?? 29 }))
      const seps = [...widths.current.entries()]
        .filter(([k]) => k.startsWith('sep'))
        .reduce((n, [, w]) => n + w, 0)
      const all = tools.reduce((n, x) => n + x.width, 0) + seps
      const next = all <= room ? new Set<string>() : overflowing(tools, room, 30)
      setSqueezed(all > room)
      setHidden((was) => (was.size === next.size && [...next].every((k) => was.has(k)) ? was : next))
    }
    fit()
    const Observer =
      (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ?? ResizeObserver
    const observer = new Observer(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fontName = (id: FontId): string => {
    const f = FONTS.find((x) => x.id === id) ?? FONTS[0]
    return 'name' in f ? f.name : t(`format.fonts.${f.id}`)
  }
  const blockName = (b: Block): string => t(`format.blocks.${b}`)
  const shownFont = here.font ? fontName(here.font) : here.family || fontName(font)

  /** What each tool is: its name, its look, and what it does (a command, or a menu at `anchor`) */
  const tools: Record<
    ToolKey,
    { label: string; icon: ReactNode; act: (anchor: Anchor) => void; on?: boolean; wide?: ReactNode }
  > = {
    undo: { label: t('format.undo'), icon: <Undo2 size={15} />, act: () => run('undo') },
    redo: { label: t('format.redo'), icon: <Redo2 size={15} />, act: () => run('redo') },
    block: {
      label: t('format.block'),
      icon: <ChevronDown size={15} />,
      wide: blockName(here.block),
      act: (a) => open('block', a)
    },
    font: {
      label: t('format.font'),
      icon: <ChevronDown size={15} />,
      wide: shownFont,
      act: (a) => open('font', a)
    },
    size: {
      label: t('format.size'),
      icon: <ChevronDown size={15} />,
      wide: here.size ?? '',
      act: (a) => open('size', a)
    },
    bold: {
      label: t('compose.bold'),
      icon: <Bold size={15} />,
      act: () => run('bold'),
      on: here.on.has('bold')
    },
    italic: {
      label: t('compose.italic'),
      icon: <Italic size={15} />,
      act: () => run('italic'),
      on: here.on.has('italic')
    },
    underline: {
      label: t('compose.underline'),
      icon: <Underline size={15} />,
      act: () => run('underline'),
      on: here.on.has('underline')
    },
    strike: {
      label: t('compose.strikethrough'),
      icon: <Strikethrough size={15} />,
      act: () => run('strikeThrough'),
      on: here.on.has('strikeThrough')
    },
    colour: { label: t('format.colour'), icon: <Baseline size={15} />, act: (a) => open('colour', a) },
    highlight: {
      label: t('format.highlight'),
      icon: <Highlighter size={15} />,
      act: (a) => open('highlight', a)
    },
    align: {
      label: t('format.align'),
      icon: here.on.has('justifyCenter') ? (
        <AlignCenter size={15} />
      ) : here.on.has('justifyRight') ? (
        <AlignRight size={15} />
      ) : (
        <AlignLeft size={15} />
      ),
      act: (a) => open('align', a)
    },
    bullets: {
      label: t('compose.bulleted'),
      icon: <List size={15} />,
      act: () => run('insertUnorderedList'),
      on: here.on.has('insertUnorderedList')
    },
    numbers: {
      label: t('compose.numbered'),
      icon: <ListOrdered size={15} />,
      act: () => run('insertOrderedList'),
      on: here.on.has('insertOrderedList')
    },
    outdent: { label: t('format.outdent'), icon: <IndentDecrease size={15} />, act: () => run('outdent') },
    indent: { label: t('format.indent'), icon: <IndentIncrease size={15} />, act: () => run('indent') },
    quote: {
      label: t('compose.quote'),
      icon: <Quote size={15} />,
      act: () => run('formatBlock', 'blockquote')
    },
    link: { label: t('format.link'), icon: <Link size={15} />, act: () => onLink() },
    picture: {
      label: t('compose.picture'),
      icon: <ImageIcon size={15} />,
      act: () => pictureInput.current?.click()
    },
    table: { label: t('format.table'), icon: <Table size={15} />, act: (a) => open('table', a) },
    line: { label: t('format.line'), icon: <Minus size={15} />, act: () => run('insertHorizontalRule') },
    code: {
      label: t('format.code'),
      icon: <Code size={15} />,
      act: () => setBlock(here.block === 'pre' ? 'div' : 'pre'),
      on: here.block === 'pre'
    },
    emoji: { label: t('format.emoji'), icon: <Smile size={15} />, act: (a) => open('emoji', a) },
    clear: {
      label: t('compose.removeFormatting'),
      icon: <RemoveFormatting size={15} />,
      act: () => run('removeFormat')
    }
  }

  const palette = (kind: 'colour' | 'highlight'): ReactNode => {
    const cmd = kind === 'colour' ? 'foreColor' : 'hiliteColor'
    return (
      <div className="fmt-palette" role="group" aria-label={tools[kind].label}>
        <div className="fmt-swatches">
          {SWATCHES.map((c) => (
            <button
              key={c}
              className="fmt-swatch"
              style={{ background: c }}
              title={c}
              aria-label={c}
              onClick={choose(() => run(cmd, c))}
            />
          ))}
        </div>
        <button className="fmt-palette-row" onClick={choose(() => run(cmd, NO_COLOUR))}>
          {t('format.automatic')}
        </button>
        <label className="fmt-palette-row">
          {t('format.moreColours')}
          <input
            type="color"
            onChange={(e) => {
              const value = e.target.value
              close()
              run(cmd, value)
            }}
          />
        </label>
      </div>
    )
  }

  let group = -1
  return (
    <>
      <div
        ref={bar}
        className={`mail-compose-tools${squeezed ? ' squeezed' : ''}`}
        role="toolbar"
        aria-label={t('format.toolbar')}
      >
        {ORDER.map(({ key, group: g }) => {
          const tool = tools[key]
          const sep = g !== group && group >= 0
          group = g
          return (
            <span key={key} className="fmt-slot">
              {sep && <span className="mail-compose-toolsep" data-sep={g} hidden={squeezed} />}
              <span data-tool={key} hidden={hidden.has(key)} className="fmt-tool">
                <button
                  className={`${tool.wide !== undefined ? `fmt-select fmt-${key}` : 'icon-btn small'}${tool.on ? ' active' : ''}`}
                  title={tool.label}
                  aria-label={tool.label}
                  aria-pressed={tool.on === undefined ? undefined : tool.on}
                  aria-haspopup={
                    tool.wide !== undefined ||
                    ['colour', 'highlight', 'align', 'table', 'emoji'].includes(key)
                      ? 'menu'
                      : undefined
                  }
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => tool.act(anchorFrom(e.currentTarget))}
                >
                  {tool.wide !== undefined ? (
                    <>
                      <span className="fmt-select-label">{tool.wide}</span>
                      {tool.icon}
                    </>
                  ) : (
                    tool.icon
                  )}
                </button>
              </span>
            </span>
          )
        })}
        {hidden.size > 0 && (
          <button
            className="icon-btn small fmt-more"
            title={t('format.more')}
            aria-label={t('format.more')}
            aria-haspopup="menu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => open('more', anchorFrom(e.currentTarget, 'right'))}
          >
            <MoreHorizontal size={15} />
          </button>
        )}
        <input
          ref={pictureInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            for (const f of e.target.files ?? []) onPicture(f)
            e.target.value = ''
          }}
        />
      </div>
      {pop?.kind === 'block' && (
        <Menu anchor={pop.anchor} onClose={close}>
          {BLOCKS.map((b) => (
            <MenuItem
              key={b}
              label={<span className={`fmt-block-${b}`}>{blockName(b)}</span>}
              checked={here.block === b}
              onClick={choose(() => setBlock(b))}
            />
          ))}
        </Menu>
      )}
      {pop?.kind === 'font' && (
        <Menu anchor={pop.anchor} onClose={close}>
          {FONTS.map((f, i) => (
            <span key={f.id} className="fmt-font-item">
              {i === 3 && <MenuSeparator />}
              <MenuItem
                label={<span style={{ fontFamily: f.stack }}>{fontName(f.id)}</span>}
                checked={here.font === f.id}
                onClick={choose(() => run('fontName', fontStack(f.id)))}
              />
            </span>
          ))}
        </Menu>
      )}
      {pop?.kind === 'size' && (
        <Menu anchor={pop.anchor} onClose={close}>
          {SIZES.map((px) => (
            <MenuItem
              key={px}
              label={String(px)}
              checked={here.size === px}
              onClick={choose(() => run('fontSize', legacySize(px)))}
            />
          ))}
        </Menu>
      )}
      {(pop?.kind === 'colour' || pop?.kind === 'highlight') && (
        <Popover anchor={pop.anchor} onClose={close} role="dialog">
          {palette(pop.kind)}
        </Popover>
      )}
      {pop?.kind === 'align' && (
        <Menu anchor={pop.anchor} onClose={close}>
          <MenuItem
            icon={<AlignLeft size={18} />}
            label={t('format.alignLeft')}
            checked={!here.on.has('justifyCenter') && !here.on.has('justifyRight')}
            onClick={choose(() => run('justifyLeft'))}
          />
          <MenuItem
            icon={<AlignCenter size={18} />}
            label={t('format.alignCenter')}
            checked={here.on.has('justifyCenter')}
            onClick={choose(() => run('justifyCenter'))}
          />
          <MenuItem
            icon={<AlignRight size={18} />}
            label={t('format.alignRight')}
            checked={here.on.has('justifyRight')}
            onClick={choose(() => run('justifyRight'))}
          />
        </Menu>
      )}
      {pop?.kind === 'table' && (
        <Popover anchor={pop.anchor} onClose={close} role="dialog">
          <TablePicker
            label={t('format.tablePick')}
            size={(rows, cols) => t('format.tableSize', { rows, cols })}
            onPick={(rows, cols) => {
              close()
              run('insertHTML', tableHtml(rows, cols))
            }}
          />
        </Popover>
      )}
      {pop?.kind === 'emoji' && (
        <EmojiPopover anchor={pop.anchor} onClose={close} onSelect={(emoji) => run('insertText', emoji)} />
      )}
      {pop?.kind === 'more' && (
        <Menu anchor={pop.anchor} onClose={close}>
          {ORDER.filter((o) => hidden.has(o.key)).map(({ key }) => {
            const tool = tools[key]
            return (
              <MenuItem
                key={key}
                icon={tool.wide !== undefined ? undefined : tool.icon}
                label={tool.wide !== undefined ? `${tool.label}: ${tool.wide}` : tool.label}
                checked={tool.on}
                onClick={() => {
                  // A tool with a menu of its own opens it where ⋯ is
                  const at = pop.anchor
                  close()
                  tool.act(at)
                }}
              />
            )
          })}
        </Menu>
      )}
      {pop?.kind === 'cell' && (
        <Menu anchor={pop.anchor} onClose={close}>
          <MenuItem label={t('format.cell.rowAbove')} onClick={() => onTable('rowAbove')} />
          <MenuItem label={t('format.cell.rowBelow')} onClick={() => onTable('rowBelow')} />
          <MenuItem label={t('format.cell.colLeft')} onClick={() => onTable('colLeft')} />
          <MenuItem label={t('format.cell.colRight')} onClick={() => onTable('colRight')} />
          <MenuSeparator />
          <MenuItem label={t('format.cell.deleteRow')} onClick={() => onTable('deleteRow')} />
          <MenuItem label={t('format.cell.deleteCol')} onClick={() => onTable('deleteCol')} />
          <MenuItem label={t('format.cell.deleteTable')} danger onClick={() => onTable('deleteTable')} />
        </Menu>
      )}
    </>
  )
}

/** A grid to pick a table's size: rows and columns up to where the pointer (or the arrow keys) is */
function TablePicker({
  label,
  size,
  onPick
}: {
  label: string
  size: (rows: number, cols: number) => string
  onPick: (rows: number, cols: number) => void
}) {
  const ROWS = 8
  const COLS = 8
  const [at, setAt] = useState({ rows: 2, cols: 3 })
  return (
    <div
      className="fmt-table-pick"
      role="grid"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        const move = (rows: number, cols: number): void => {
          e.preventDefault()
          setAt((a) => ({
            rows: Math.max(1, Math.min(ROWS, a.rows + rows)),
            cols: Math.max(1, Math.min(COLS, a.cols + cols))
          }))
        }
        if (e.key === 'ArrowDown') move(1, 0)
        else if (e.key === 'ArrowUp') move(-1, 0)
        else if (e.key === 'ArrowRight') move(0, 1)
        else if (e.key === 'ArrowLeft') move(0, -1)
        else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPick(at.rows, at.cols)
        }
      }}
    >
      <div className="fmt-table-grid" onMouseDown={(e) => e.preventDefault()}>
        {Array.from({ length: ROWS * COLS }, (_, i) => {
          const r = Math.floor(i / COLS) + 1
          const c = (i % COLS) + 1
          return (
            <button
              key={i}
              tabIndex={-1}
              className={`fmt-table-cell${r <= at.rows && c <= at.cols ? ' on' : ''}`}
              aria-label={size(r, c)}
              onMouseEnter={() => setAt({ rows: r, cols: c })}
              onClick={() => onPick(r, c)}
            />
          )
        })}
      </div>
      <div className="fmt-table-size">{size(at.rows, at.cols)}</div>
    </div>
  )
}
