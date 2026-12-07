import { useEffect, useReducer, useRef, useState } from 'react'
import { Editor, type NodeViewRenderer } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import Placeholder from '@tiptap/extension-placeholder'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  Strikethrough,
  Table as TableIcon
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { media } from '@shared/ipc'
import { t as translate } from '@renderer/i18n'
import { noteExtensions } from '@renderer/lib/collab/schema'
import { FIELD } from '@renderer/lib/collab/ydoc'
import { setApp, useApp } from '@renderer/store/app'
import {
  TextSession,
  type CollabPerson,
  type CollabView,
  type SessionOptions
} from '@renderer/sync/text-session'

// Hubbub's own editor for notes: Markdown formats as you type (or with the buttons above it), in Hubbub's
// colors, and everyone who has the note open (here, or in Nextcloud Text on the web) writes in it
// together, live, each with their cursor and name. See sync/text-session for how it's kept and shared.

export interface TextSessionState {
  session: TextSession
  view: CollabView
}

/**
 * A note's shared document, open while the component is: null for none (no file yet). `prepare` runs
 * before it's opened, `after` once it's closed (a note renamed after its first line, which can't be while
 * the file is held open).
 */
export function useTextSession(
  accountId: string,
  fileId: number | null,
  options: SessionOptions & { prepare?: () => Promise<void>; after?: () => void } = {}
): TextSessionState | null {
  const [state, setState] = useState<TextSessionState | null>(null)
  const opts = useRef(options)
  opts.current = options
  useEffect(() => {
    if (fileId == null) return setState(null)
    const session = new TextSession(accountId, fileId, {
      label: () => opts.current.label?.() ?? translate('notes:editor.wroteInNote'),
      keepCopy: (markdown) => opts.current.keepCopy?.(markdown),
      seed: () => opts.current.seed?.() ?? Promise.resolve(null)
    })
    setState({ session, view: session.view })
    const off = session.subscribe(() => setState({ session, view: session.view }))
    let gone = false
    void (opts.current.prepare?.() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => (gone ? undefined : session.start()))
    return () => {
      gone = true
      off()
      void session.close().then(() => opts.current.after?.())
    }
  }, [accountId, fileId])
  return state
}

/** Whether the document has anything in it yet (kept on this computer, or read) */
export const hasContent = (session: TextSession): boolean => session.doc.getXmlFragment(FIELD).length > 0

/** Others' cursors: a line in their color, with their name above it */
function caret(user: { name?: string; color?: string }): HTMLElement {
  const line = document.createElement('span')
  line.className = 'collab-caret'
  line.style.borderColor = user.color ?? '#888'
  const label = document.createElement('span')
  label.className = 'collab-caret-name'
  label.style.backgroundColor = user.color ?? '#888'
  label.textContent = user.name || translate('notes:editor.guest')
  line.append(label)
  return line
}

/**
 * Where an image in a note is shown from: an attachment of the note (Text keeps them in a folder next to
 * it, `.attachments.<id>/…`) or an image on the note's server, through the server with the account's
 * sign-in; an image written into the note as it is. Others (on other sites) aren't loaded: null.
 */
export function noteImageUrl(
  src: string,
  note: { accountId: string; fileId: number; serverUrl: string }
): string | null {
  const server = note.serverUrl.replace(/\/+$/, '')
  const attachment = /^\.attachments\.\d+\/([^?]+)/.exec(src)
  if (attachment) {
    let name = attachment[1]
    try {
      name = decodeURIComponent(name)
    } catch {
      // Written as it is
    }
    return media.serverImage(
      note.accountId,
      `${server}/index.php/apps/text/image?fileId=${note.fileId}&imageFileName=${encodeURIComponent(name)}`
    )
  }
  if (/^data:image\//i.test(src)) return src
  if (server && src.startsWith(`${server}/`)) return media.serverImage(note.accountId, src)
  return null
}

/** Images in a note, as an image (fitting the page), or their name where they can't be shown */
function imageView(note: { accountId: string; fileId: number; serverUrl: string }): NodeViewRenderer {
  return ({ node: first }) => {
    const inline = first.type.name === 'imageInline'
    const dom = document.createElement(inline ? 'span' : 'figure')
    dom.className = `note-image${inline ? ' inline' : ''}`
    dom.contentEditable = 'false'
    let shown = ''
    const show = (node: typeof first): void => {
      const src = (node.attrs.src as string | null) ?? ''
      const alt = (node.attrs.alt as string | null) ?? ''
      const key = `${src}\n${alt}`
      if (key === shown) return
      shown = key
      const missing = (): void => {
        const name = document.createElement('span')
        name.className = 'note-image-missing'
        name.textContent = alt || src.split('/').pop() || translate('notes:editor.image')
        name.title = src
        dom.replaceChildren(name)
      }
      const url = noteImageUrl(src, note)
      if (!url) return missing()
      const img = document.createElement('img')
      img.src = url
      img.alt = alt
      img.draggable = false
      if (node.attrs.title) img.title = node.attrs.title as string
      img.onerror = missing
      dom.replaceChildren(img)
    }
    show(first)
    return {
      dom,
      update: (node) => {
        if (node.type !== first.type) return false
        show(node)
        return true
      }
    }
  }
}

export function CollabEditor({
  session,
  readOnly,
  placeholder,
  autoFocus,
  toolbar = true,
  className
}: {
  session: TextSession
  readOnly?: boolean
  placeholder?: string
  autoFocus?: boolean
  toolbar?: boolean
  className?: string
}) {
  const { t } = useTranslation('notes')
  const host = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const doc = session.doc
  const awareness = session.awareness
  const serverUrl = useApp((s) => s.accounts[session.accountId]?.info.serverUrl ?? '')

  useEffect(() => {
    if (!host.current) return
    const e = new Editor({
      element: host.current,
      extensions: [
        ...noteExtensions({
          imageView: imageView({ accountId: session.accountId, fileId: session.fileId, serverUrl })
        }),
        Collaboration.configure({ document: doc, field: FIELD }),
        CollaborationCaret.configure({
          provider: { awareness },
          user: awareness.getLocalState()?.user ?? { name: '', color: '#888888' },
          render: caret
        }),
        Placeholder.configure({ placeholder: placeholder ?? t('editor.placeholder') })
      ],
      editable: !readOnly,
      autofocus: autoFocus ? 'end' : false,
      editorProps: {
        attributes: { class: 'collab-doc', spellcheck: 'true' },
        // A link opens in the browser with ⌘ or Ctrl held (a click alone places the cursor in it)
        handleClick: (_view, _pos, event) => {
          const a = (event.target as HTMLElement | null)?.closest('a')
          const href = a?.getAttribute('href')
          if (!href || !(event.metaKey || event.ctrlKey)) return false
          if (/^https?:\/\//i.test(href)) void window.hubbub.app.openExternal(href)
          return true
        }
      }
    })
    setEditor(e)
    return () => {
      setEditor(null)
      e.destroy()
    }
    // A new editor for a new document (the note's document started over); readOnly follows below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, awareness])

  useEffect(() => {
    editor?.setEditable(!readOnly)
  }, [editor, readOnly])

  return (
    <div className={`collab-editor${className ? ` ${className}` : ''}`}>
      {toolbar && editor && !readOnly && <Toolbar editor={editor} />}
      <div ref={host} className="collab-host" />
    </div>
  )
}

function Toolbar({ editor }: { editor: Editor }) {
  const { t } = useTranslation(['notes', 'common'])
  // Shows what's on where the cursor is
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    editor.on('transaction', rerender)
    return () => void editor.off('transaction', rerender)
  }, [editor])
  const chain = (): ReturnType<Editor['chain']> => editor.chain().focus()
  const button = (
    title: string,
    icon: React.ReactNode,
    active: boolean,
    run: () => void
  ): React.ReactNode => (
    <button
      key={title}
      type="button"
      className={`icon-btn small${active ? ' active' : ''}`}
      title={title}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {icon}
    </button>
  )
  const link = (): void => {
    const current = editor.getAttributes('link').href as string | undefined
    setApp({
      modal: {
        type: 'ask-name',
        title: current ? t('editor.changeLink') : t('editor.addLink'),
        placeholder: 'https://…',
        confirmLabel: t('common:actions.save'),
        initial: current ?? '',
        allowEmpty: true,
        onSubmit: async (url) => {
          const href = url.trim()
          if (!href) chain().extendMarkRange('link').unsetLink().run()
          else if (!/^(https?:|mailto:)/i.test(href)) return t('editor.linkStart')
          else if (editor.state.selection.empty && !current)
            chain()
              .insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] })
              .run()
          else chain().extendMarkRange('link').setLink({ href }).run()
        }
      }
    })
  }
  const size = 15
  return (
    <div className="collab-toolbar" role="toolbar" aria-label={t('toolbar.label')}>
      {button(t('toolbar.bold'), <Bold size={size} />, editor.isActive('strong'), () =>
        chain().toggleBold().run()
      )}
      {button(t('toolbar.italic'), <Italic size={size} />, editor.isActive('em'), () =>
        chain().toggleItalic().run()
      )}
      {button(t('toolbar.strikethrough'), <Strikethrough size={size} />, editor.isActive('strike'), () =>
        chain().toggleStrike().run()
      )}
      {button(
        t('toolbar.code'),
        <Code size={size} />,
        editor.isActive('code') || editor.isActive('codeBlock'),
        () => (editor.state.selection.empty ? chain().toggleCodeBlock().run() : chain().toggleCode().run())
      )}
      {button(t('toolbar.link'), <Link2 size={size} />, editor.isActive('link'), link)}
      <span className="collab-toolbar-gap" />
      {button(
        t('toolbar.heading', { level: 1 }),
        <Heading1 size={size} />,
        editor.isActive('heading', { level: 1 }),
        () => chain().toggleHeading({ level: 1 }).run()
      )}
      {button(
        t('toolbar.heading', { level: 2 }),
        <Heading2 size={size} />,
        editor.isActive('heading', { level: 2 }),
        () => chain().toggleHeading({ level: 2 }).run()
      )}
      {button(
        t('toolbar.heading', { level: 3 }),
        <Heading3 size={size} />,
        editor.isActive('heading', { level: 3 }),
        () => chain().toggleHeading({ level: 3 }).run()
      )}
      <span className="collab-toolbar-gap" />
      {button(t('toolbar.bulletList'), <List size={size} />, editor.isActive('bulletList'), () =>
        chain().toggleBulletList().run()
      )}
      {button(t('toolbar.numberedList'), <ListOrdered size={size} />, editor.isActive('orderedList'), () =>
        chain().toggleOrderedList().run()
      )}
      {button(t('toolbar.todoList'), <ListChecks size={size} />, editor.isActive('taskList'), () =>
        chain().toggleTaskList().run()
      )}
      {button(t('toolbar.quote'), <Quote size={size} />, editor.isActive('blockquote'), () =>
        chain().toggleBlockquote().run()
      )}
      {button(t('toolbar.table'), <TableIcon size={size} />, editor.isActive('table'), () =>
        chain().insertTable().run()
      )}
    </div>
  )
}

/** "Bob is here", "Bob and Carol are here" */
export function othersHere(others: CollabPerson[]): string {
  const names = [...new Set(others.map((o) => o.name))]
  if (!names.length) return ''
  if (names.length === 1) return translate('notes:editor.hereOne', { name: names[0] })
  return translate('notes:editor.hereMany', {
    list: names.slice(0, -1).join(', '),
    last: names[names.length - 1]
  })
}

/** The people writing in it now, as colored dots with their names */
export function CollabPeople({ others }: { others: CollabPerson[] }) {
  if (!others.length) return null
  return (
    <span className="collab-people" title={othersHere(others)}>
      {others.slice(0, 5).map((o) => (
        <span key={o.session} className="collab-person" style={{ backgroundColor: o.color }}>
          {o.name.slice(0, 1).toUpperCase()}
        </span>
      ))}
      <span className="collab-people-text">{othersHere(others)}</span>
    </span>
  )
}

/** How the note's writing is kept, in words */
export function collabSaving(view: CollabView): 'saving' | 'saved' | 'offline' | 'opening' {
  if (view.status === 'offline') return 'offline'
  if (view.status === 'opening') return 'opening'
  return view.sent && view.saved ? 'saved' : 'saving'
}
