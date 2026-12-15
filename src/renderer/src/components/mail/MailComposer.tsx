import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import {
  Bold,
  CalendarClock,
  ChevronDown,
  Clock,
  Cloud,
  FileText,
  Image as ImageIcon,
  Italic,
  Link,
  List,
  ListOrdered,
  ArrowDownRight,
  Maximize2,
  Minimize2,
  ExternalLink,
  PanelBottomClose,
  Move,
  Paperclip,
  Quote,
  RemoveFormatting,
  Save,
  Send,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Lock,
  LockOpen,
  FileSignature,
  Pencil,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailAddress, SecurityStatus } from '@shared/mail'
import { searchContacts } from '@renderer/lib/contacts'
import {
  escapeHtml,
  formatAddress,
  isEmail,
  mentionsAttachment,
  parseAddresses,
  quoteHeaderSource,
  textToHtml
} from '@renderer/lib/mail-compose'
import { quoteSafe } from '@renderer/lib/mail-quote'
import {
  plainSignature,
  signatureBlock,
  signatureKey,
  swapPlainSignature,
  type MailSignature
} from '@renderer/lib/mail-signatures'
import { signatureForMessage, signaturesOf } from '@renderer/sync/mail-signatures'
import { writtenPrint } from '@renderer/lib/mail-draft'
import { formatBytes } from '@renderer/lib/messages'
import { setApp, showToast, type useApp } from '@renderer/store/app'
import { contactsOf, useContacts } from '@renderer/store/contacts'
import {
  composeById,
  updateComposeById,
  useMail,
  type Compose,
  type ComposeAttachment,
  type MailLink
} from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { loadAddressBooks } from '@renderer/sync/contact-book'
import { correspondentsFor } from '@renderer/sync/correspondents'
import { useMsSuggestions } from '@renderer/sync/ms-directory'
import {
  backendOf,
  changeCompose,
  closeCompose,
  composeWorthKeeping,
  discardCompose,
  keepEditorText,
  minimizeCompose,
  popInCompose,
  popOutCompose,
  recentRecipients,
  saveCompose,
  applyAutoSecurity,
  securityDefault,
  sendsFor,
  sendCompose,
  setEditorReader
} from '@renderer/sync/mail'
import { pickTime } from '@renderer/sync/messaging'
import { Menu, MenuItem, MenuSeparator, MenuTitle, anchorFrom, useMenuState } from '../common/Menu'
import { OfferTimes } from '../common/OfferTimes'
import { calendarOn } from '@renderer/sync/calendar-access'
import { linkBlock, linkLimit } from '@renderer/sync/mail-links'
import { draggedKinds, droppedItem } from '@renderer/lib/drag'
import { emailsOf } from '@renderer/sync/person'
import { fromLabel } from '@renderer/sync/mail-accounts'
import { LargeFiles, LinkChips, type BigFile } from './LargeFiles'
import { useComposePanel } from './compose-panel'
import { useSaveLabel } from './ComposeBars'

// Writing a message: who it goes to (with suggestions from your contacts and the people you wrote to),
// the subject, and the text, with formatting or as plain text. Pictures pasted or dropped into the text
// go along in it; other files dropped are attached. It's saved as a draft by itself every few seconds.
// It floats over Mail, or fills a window of its own (see ComposeWindow.tsx): there its dialogs and menus
// open in that window, and the editor works with that window's document.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

const MAX_FILE = 25 * 1024 * 1024

function readFile(file: File): Promise<Uint8Array> {
  return file.arrayBuffer().then((b) => new Uint8Array(b))
}

function dataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** The composer in Mail, or (`inWindow`: the message's id) the one filling the message's own window */
export function MailComposer({ inWindow }: { inWindow?: string }) {
  const c = useMail((s) => (inWindow ? s.shelf.find((x) => x.id === inWindow) : s.compose))
  return c ? <Composer c={c} inWindow={inWindow} /> : null
}

function Composer({ c, inWindow }: { c: Compose; inWindow?: string }) {
  const { t } = useTranslation(['mail', 'common'])
  const accounts = useMail((s) => s.accounts[c.accountId]?.accounts ?? NONE)
  const editor = useRef<HTMLDivElement | null>(null)
  // The editor going away (plain text chosen, the composer closing because another part is shown): what's
  // typed in it is kept in the message first, so it's there when the composer shows it again
  const id = c.id
  const editorRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el && editor.current) keepEditorText(id)
      editor.current = el
    },
    [id]
  )
  /** Asking whether to throw the draft away */
  const [confirm, setConfirm] = useState(false)
  const saveLabel = useSaveLabel()
  const [large, setLarge] = useState(false)
  const panel = useComposePanel(large)
  // Other messages waiting as bars: the composer in its corner stays above them
  const withBars = useMail((s) => s.shelf.some((x) => x.accountId === c.accountId && !x.window))
  /** The document and window the editor is in: Hubbub's, or the message's own window */
  const doc = (): Document => editor.current?.ownerDocument ?? document
  const win = (): Window => doc().defaultView ?? window
  /** A dialog: in the message's own window when it has one */
  const dialog = (modal: NonNullable<ReturnType<typeof useApp.getState>['modal']>): void =>
    setApp({ modal: { ...modal, ...(inWindow ? { window: inWindow } : {}) } })
  const sendMenu = useMenuState()
  const templateMenu = useMenuState()
  const securityMenu = useMenuState()
  const [offer, setOffer] = useState(false)
  const [keys, setKeys] = useState<SecurityStatus | null>(null)
  const templates = usePrefs((s) => s.mailTemplates)
  const fileInput = useRef<HTMLInputElement>(null)
  const [big, setBig] = useState<BigFile[]>([])
  const [limit, setLimit] = useState(10 * 1024 * 1024)
  const limitMb = usePrefs((s) => s.mailLinkLimitMb)
  useEffect(() => {
    void linkLimit(c.accountId).then(setLimit)
  }, [c.accountId, limitMb])
  // How far sending is, from the main process (mail server accounts)
  useEffect(
    () =>
      window.hubbub.mail.onSendProgress((p) =>
        useMail.setState((s) => {
          if (s.compose?.sending) s.compose.progress = { sent: p.sent, total: p.total }
        })
      ),
    []
  )

  // The editor starts with its text once; after that it's the editor's own
  useEffect(() => {
    if (editor.current && !c.plain) {
      // Whatever the text came from (a quoted mail, a draft made elsewhere): nothing in it styles or
      // covers anything but itself
      editor.current.innerHTML = quoteSafe(c.startHtml)
      // What it says before anything is typed, to tell later whether anything was
      const el = editor.current
      if (c.saved === 'new')
        updateComposeById(id, (x) => void (x.start = writtenPrint({ ...x, text: el.innerText })))
      editor.current.focus()
      // The cursor at the start, above the signature and quote
      const range = doc().createRange()
      range.setStart(editor.current, 0)
      range.collapse(true)
      const sel = win().getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.plain])

  useEffect(() => {
    setEditorReader(id, () => {
      const el = editor.current
      const now = composeById(id)
      // Plain text is in the message itself; while made smaller, the editor holds what was kept when it
      // was (and a hidden editor's text has no line breaks)
      if (!el || !now || now.plain || now.minimized) return null
      return { html: el.innerHTML, text: el.innerText }
    })
    return () => setEditorReader(id, null)
  }, [id])

  // Saved as a draft a few seconds after the last change
  useEffect(() => {
    if (c.saved !== 'changed') return
    const t = setTimeout(() => void saveCompose(id), 5000)
    return () => clearTimeout(t)
  }, [id, c.saved, c.subject, c.to, c.cc, c.bcc, c.attachments, c.text])

  const identities = useMemo(
    () => accounts.flatMap((a) => a.identities.map((i) => ({ account: a.id, identity: i }))),
    [accounts]
  )
  /** The address it's sent from */
  const fromAccount = accounts.find((a) => a.id === c.account)
  const identity = fromAccount?.identities.find((i) => i.id === c.identityId) ?? fromAccount?.identities[0]
  const signatures = usePrefs((s) =>
    identity?.email ? s.mailSignatures[signatureKey(identity.email)] : undefined
  )
  const signatureMenu = useMenuState()
  /** Changes this message */
  const change = (fn: (x: Compose) => void): void => changeCompose(fn, id)
  const changed = (): void => change(() => undefined)

  const swapSignature = (account: string, identityId: string): void => {
    const acc = accounts.find((a) => a.id === account)
    const next = acc?.identities.find((i) => i.id === identityId)
    change((x) => {
      x.account = account
      x.identityId = identityId
      x.security = securityDefault(c.accountId, next?.email, account)
      x.securityAuto = !usePrefs.getState().mailSecurityDefaults[(next?.email ?? '').toLowerCase()]
    })
    void applyAutoSecurity(c.id)
    // That address's signature for this kind of message
    putSignature(next ? signatureForMessage(next, c.signatureUse ?? 'new') : null)
  }

  /** The signature in the message now (its HTML), to replace in plain text */
  const currentSignature = (): string =>
    (identity?.email && signaturesOf(identity.email)?.list.find((x) => x.id === c.signatureId)?.html) || ''

  /** Puts a signature in the message in place of the one there (null: none) */
  const putSignature = (sig: MailSignature | null): void => {
    const html = sig?.html ?? ''
    const el = editor.current
    if (c.plain || !el) {
      const old = plainSignature(currentSignature())
      change((x) => {
        x.text = swapPlainSignature(
          x.text,
          old,
          plainSignature(html),
          x.text.search(new RegExp(`\\n\\n(${quoteHeaderSource()})\\n`))
        )
        x.signatureId = sig?.id ?? null
      })
      return
    }
    const there = el.querySelector('.hubbub-signature')
    const block = signatureBlock(html)
    if (there && block) there.outerHTML = block
    else if (there) there.remove()
    else if (block) {
      const div = doc().createElement('div')
      div.innerHTML = block
      const node = div.firstElementChild ?? div
      // Above the quoted message (after the empty line before it), else at the end
      const quote = el.querySelector('.hubbub-quote, blockquote')
      const at = quote?.previousElementSibling ?? quote
      if (at) el.insertBefore(node, at)
      else el.appendChild(node)
    }
    change((x) => void (x.signatureId = sig?.id ?? null))
  }

  const addFiles = async (files: FileList | File[]): Promise<void> => {
    // Taken at once: the file picker's list empties when it's reset
    const all = [...files]
    const list: ComposeAttachment[] = []
    const lim = await linkLimit(c.accountId)
    const tooBig: BigFile[] = []
    for (const f of all) {
      // Larger than the mail (or its server) should carry: offered as a link
      if (f.size > lim || f.size > MAX_FILE) {
        tooBig.push({ id: crypto.randomUUID(), file: f, attachable: f.size <= MAX_FILE })
        continue
      }
      list.push({
        uid: crypto.randomUUID(),
        kind: 'file',
        name: f.name,
        type: f.type || 'application/octet-stream',
        data: await readFile(f),
        size: f.size
      })
    }
    if (list.length) change((x) => void x.attachments.push(...list))
    if (tooBig.length) setBig((b) => [...b, ...tooBig])
  }

  const attachAnyway = async (f: BigFile): Promise<void> => {
    setBig((b) => b.filter((x) => x.id !== f.id))
    const data = await readFile(f.file)
    change(
      (x) =>
        void x.attachments.push({
          uid: crypto.randomUUID(),
          kind: 'file',
          name: f.file.name,
          type: f.file.type || 'application/octet-stream',
          data,
          size: f.file.size
        })
    )
  }

  /** A link to a large file into the text: above the signature and the quote */
  const linked = (f: BigFile, link: MailLink): void => {
    setBig((b) => b.filter((x) => x.id !== f.id))
    const block = linkBlock(link)
    const el = editor.current
    if (c.plain || !el) {
      change((x) => {
        const at = x.text.search(new RegExp(`\\n-- \\n|\\n\\n(${quoteHeaderSource()})\\n`))
        x.text =
          at >= 0
            ? `${x.text.slice(0, at)}\n\n${block.text}${x.text.slice(at)}`
            : `${x.text}\n\n${block.text}\n`
        x.links = [...(x.links ?? []), link]
      })
      return
    }
    const div = doc().createElement('div')
    div.innerHTML = block.html
    const node = div.firstElementChild ?? div
    const before = el.querySelector('.hubbub-signature') ?? el.querySelector('blockquote')
    const anchor = before?.previousElementSibling ?? before
    if (anchor) el.insertBefore(node, anchor)
    else el.appendChild(node)
    change((x) => void (x.links = [...(x.links ?? []), link]))
  }

  const fromNextcloud = (): void => {
    dialog({
      type: 'pick-files',
      accountId: c.accountId,
      title: t('compose.attachFromNextcloud'),
      confirmLabel: t('compose.attach'),
      onPick: (files) =>
        change((x) => {
          for (const f of files)
            x.attachments.push({
              uid: crypto.randomUUID(),
              kind: 'nextcloud',
              name: f.name,
              type: f.mime || 'application/octet-stream',
              path: f.path,
              size: f.size
            })
        })
    })
  }

  const insertImage = async (file: File): Promise<void> => {
    if (file.size > 5 * 1024 * 1024) {
      showToast(t('compose.pictureTooBig'))
      return addFiles([file])
    }
    editor.current?.focus()
    doc().execCommand(
      'insertHTML',
      false,
      `<img src="${await dataUrl(file)}" alt="${escapeHtml(file.name)}">`
    )
    changed()
  }

  const onPaste = (e: ClipboardEvent): void => {
    const images = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (!images.length) return
    e.preventDefault()
    for (const f of images) void insertImage(f)
  }

  const onDrop = (e: DragEvent, inText: boolean): void => {
    // From Files: attached from Nextcloud; a person: added to To
    const item = droppedItem(e, ['file', 'person'])
    if (item) {
      e.preventDefault()
      e.stopPropagation()
      if (item.kind === 'file')
        change(
          (x) =>
            void x.attachments.push({
              uid: crypto.randomUUID(),
              kind: 'nextcloud',
              name: item.name,
              type: item.mime || 'application/octet-stream',
              path: item.path,
              ...(item.size !== undefined ? { size: item.size } : {})
            })
        )
      else if (item.kind === 'person')
        void (async () => {
          // A server user dragged from the chat: their address from their profile or card
          const email =
            item.email ??
            (await emailsOf(c.accountId, { userId: item.userId, name: item.name }).catch(() => []))[0]
          if (!email) return showToast(t('compose.noAddress', { name: item.name }), 'error')
          change((x) => {
            if (![...x.to, ...x.cc, ...x.bcc].some((a) => a.email.toLowerCase() === email.toLowerCase()))
              x.to.push({ email, name: item.name })
          })
        })()
      return
    }
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    e.stopPropagation()
    const files = [...e.dataTransfer.files]
    const pictures = inText && !c.plain ? files.filter((f) => f.type.startsWith('image/')) : []
    for (const f of pictures) void insertImage(f)
    void addFiles(files.filter((f) => !pictures.includes(f)))
  }

  const command = (cmd: string, value?: string) => () => {
    editor.current?.focus()
    doc().execCommand(cmd, false, value)
    changed()
  }

  const link = (): void => {
    const sel = win().getSelection()
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null
    dialog({
      type: 'ask-name',
      title: t('compose.linkTo'),
      placeholder: 'https://',
      confirmLabel: t('compose.addLink'),
      onSubmit: async (url) => {
        const href = /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
        editor.current?.focus()
        if (range) {
          sel?.removeAllRanges()
          sel?.addRange(range)
        }
        if (range && !range.collapsed) doc().execCommand('createLink', false, href)
        else doc().execCommand('insertHTML', false, `<a href="${escapeHtml(href)}">${escapeHtml(href)}</a>`)
        changed()
      }
    })
  }

  const togglePlain = (): void => {
    if (!c.plain) {
      const text = editor.current?.innerText ?? ''
      change((x) => {
        x.plain = true
        x.text = text
      })
    } else {
      change((x) => {
        x.plain = false
        x.startHtml = textToHtml(x.text)
      })
    }
  }

  const send = (at?: number): void => {
    const text = c.plain ? c.text : (editor.current?.innerText ?? '')
    const go = (): void => void sendCompose(at, id)
    if (!c.attachments.length && mentionsAttachment(text)) {
      dialog({
        type: 'confirm',
        title: t('compose.noAttachmentTitle'),
        body: t('compose.noAttachmentBody'),
        confirmLabel: at ? t('compose.scheduleAnyway') : t('compose.sendAnyway'),
        onConfirm: go
      })
    } else go()
  }

  const sendLater = (): void => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    tomorrow.setHours(8, 0, 0, 0)
    pickTime(
      t('compose.sendLaterTitle'),
      t('compose.schedule'),
      Math.floor(tomorrow.getTime() / 1000),
      (unix) => {
        if (unix * 1000 < Date.now() + 60_000) {
          showToast(t('compose.futureTime'), 'error')
          return
        }
        send(unix * 1000)
      },
      inWindow
    )
  }

  /** Close (and Escape): kept in Drafts without asking (a message with nothing in it just goes) */
  const close = (): void => void closeCompose('save', id)

  /** Discard: asks first only when something would be lost; it can be undone for a few seconds after */
  const discard = (): void => {
    if (composeWorthKeeping(id)) setConfirm(true)
    else discardCompose(id)
  }

  const insertTemplate = (id: string): void => {
    const tpl = templates.find((x) => x.id === id)
    if (!tpl) return
    if (!c.subject && tpl.subject) change((x) => void (x.subject = tpl.subject))
    if (c.plain) {
      const plain = new DOMParser().parseFromString(tpl.html, 'text/html').body.innerText
      change((x) => void (x.text = `${plain}${x.text}`))
    } else {
      editor.current?.focus()
      doc().execCommand('insertHTML', false, tpl.html)
      changed()
    }
  }

  const saveTemplate = (): void => {
    const clone = editor.current?.cloneNode(true) as HTMLElement | undefined
    clone?.querySelector('.hubbub-signature')?.remove()
    const html = c.plain ? textToHtml(c.text) : (clone?.innerHTML ?? '')
    dialog({
      type: 'ask-name',
      title: t('compose.saveTemplateTitle'),
      placeholder: t('compose.templateName'),
      confirmLabel: t('common:actions.save'),
      initial: c.subject,
      onSubmit: async (name) => {
        if (!name.trim()) return false
        const prefs = usePrefs.getState()
        prefs.set({
          mailTemplates: [
            ...prefs.mailTemplates,
            { id: crypto.randomUUID().slice(0, 8), name: name.trim(), subject: c.subject, html }
          ]
        })
        showToast(t('compose.templateSaved'))
      }
    })
  }

  const onKey = (e: KeyboardEvent): void => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      send()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      // Asking whether to discard: Escape is "keep editing"
      if (confirm) setConfirm(false)
      else close()
    }
  }

  const status = saveLabel(c)

  const identityKey = `${c.account}/${c.identityId}`
  // Made smaller, it stays as it is, only out of sight (see ComposeBars): the editor keeps what's typed
  // in it, where the cursor was, and what can be undone
  return (
    <div
      className={inWindow ? 'mail-compose-window' : 'mail-compose-backdrop'}
      hidden={c.minimized && !inWindow}
      ref={inWindow ? undefined : panel.layerRef}
    >
      <div
        ref={inWindow ? undefined : panel.panelRef}
        className={`mail-compose${inWindow ? ' in-window' : large ? ' large' : panel.floating ? ' floating' : withBars ? ' above-bars' : ''}`}
        style={inWindow ? undefined : panel.style}
        role={inWindow ? 'main' : 'dialog'}
        aria-label={t('sidebar.newMessage')}
        onKeyDown={onKey}
        onDragOver={(e) =>
          (e.dataTransfer.types.includes('Files') ||
            draggedKinds(e.dataTransfer.types).some((k) => k === 'file' || k === 'person')) &&
          e.preventDefault()
        }
        onDrop={(e) => onDrop(e, false)}
      >
        <header className="mail-compose-head" {...(inWindow ? {} : panel.head)}>
          <span className="mail-compose-title">{c.subject || t('sidebar.newMessage')}</span>
          <span className={`mail-compose-status${c.saved === 'failed' ? ' failed' : ''}`} role="status">
            {status}
          </span>
          {inWindow && (
            <button
              className="icon-btn small"
              title={t('mailRead.window.popIn')}
              onClick={() => popInCompose(id)}
            >
              <PanelBottomClose size={15} />
            </button>
          )}
          {!large && !inWindow && (
            <button
              className="icon-btn small mail-compose-move"
              title={t('mailUx.panel.move')}
              aria-label={t('mailUx.panel.move')}
              onKeyDown={panel.onMoveKey}
            >
              <Move size={15} />
            </button>
          )}
          {panel.floating && !inWindow && (
            <button className="icon-btn small" title={t('mailUx.panel.dock')} onClick={panel.dock}>
              <ArrowDownRight size={15} />
            </button>
          )}
          {!inWindow && (
            <>
              <button
                className="icon-btn small"
                title={t('compose.minimize')}
                onClick={() => minimizeCompose(true)}
              >
                <Minimize2 size={15} />
              </button>
              <button className="icon-btn small" title={t('mailRead.window.popOut')} onClick={popOutCompose}>
                <ExternalLink size={15} />
              </button>
              <button
                className="icon-btn small"
                title={large ? t('compose.smaller') : t('compose.larger')}
                onClick={() => setLarge(!large)}
              >
                <Maximize2 size={15} />
              </button>
            </>
          )}
          <button className="icon-btn small" title={t('mailUx.closeKeeps')} onClick={close}>
            <X size={16} />
          </button>
        </header>
        {identities.length > 1 && (
          <div className="mail-compose-row">
            <span className="mail-compose-label">{t('compose.from')}</span>
            <select
              className="mail-compose-from"
              value={identityKey}
              onChange={(e) => {
                const [account, ...rest] = e.target.value.split('/')
                swapSignature(account, rest.join('/'))
              }}
            >
              {identities.map(({ account, identity }) => (
                <option key={`${account}/${identity.id}`} value={`${account}/${identity.id}`}>
                  {fromLabel(c.accountId, account, identity)}
                </option>
              ))}
            </select>
          </div>
        )}
        <RecipientRow
          label={t('compose.to')}
          accountId={c.accountId}
          list={c.to}
          onChange={(list) => change((x) => void (x.to = list))}
          extra={
            <span className="mail-compose-ccbcc">
              {!c.showCc && (
                <button className="link-btn" onClick={() => change((x) => void (x.showCc = true))}>
                  {t('compose.cc')}
                </button>
              )}
              {!c.showBcc && (
                <button className="link-btn" onClick={() => change((x) => void (x.showBcc = true))}>
                  {t('compose.bcc')}
                </button>
              )}
            </span>
          }
          autoFocus={!c.to.length}
        />
        {c.showCc && (
          <RecipientRow
            label={t('compose.cc')}
            accountId={c.accountId}
            list={c.cc}
            onChange={(list) => change((x) => void (x.cc = list))}
          />
        )}
        {c.showBcc && (
          <RecipientRow
            label={t('compose.bcc')}
            accountId={c.accountId}
            list={c.bcc}
            onChange={(list) => change((x) => void (x.bcc = list))}
          />
        )}
        <div className="mail-compose-row">
          <input
            className="mail-compose-subject"
            placeholder={t('compose.subject')}
            value={c.subject}
            onChange={(e) => change((x) => void (x.subject = e.target.value))}
          />
        </div>
        {!c.plain && (
          <div className="mail-compose-tools">
            <button
              className="icon-btn small"
              title={t('compose.bold')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('bold')}
            >
              <Bold size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.italic')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('italic')}
            >
              <Italic size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.underline')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('underline')}
            >
              <Underline size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.strikethrough')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('strikeThrough')}
            >
              <Strikethrough size={15} />
            </button>
            <span className="mail-compose-toolsep" />
            <button
              className="icon-btn small"
              title={t('compose.bulleted')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('insertUnorderedList')}
            >
              <List size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.numbered')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('insertOrderedList')}
            >
              <ListOrdered size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.quote')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('formatBlock', 'blockquote')}
            >
              <Quote size={15} />
            </button>
            <button
              className="icon-btn small"
              title={t('compose.link')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={link}
            >
              <Link size={15} />
            </button>
            <label className="icon-btn small" title={t('compose.picture')}>
              <ImageIcon size={15} />
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  for (const f of e.target.files ?? []) void insertImage(f)
                  e.target.value = ''
                }}
              />
            </label>
            <button
              className="icon-btn small"
              title={t('compose.removeFormatting')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={command('removeFormat')}
            >
              <RemoveFormatting size={15} />
            </button>
          </div>
        )}
        {c.plain ? (
          <textarea
            className="mail-compose-text"
            value={c.text}
            autoFocus={!!c.to.length}
            onChange={(e) => change((x) => void (x.text = e.target.value))}
            onDrop={(e) => onDrop(e, false)}
          />
        ) : (
          <div
            ref={editorRef}
            className="mail-compose-editor"
            contentEditable
            suppressContentEditableWarning
            spellCheck
            onInput={changed}
            onPaste={onPaste}
            onDrop={(e) => onDrop(e, true)}
          />
        )}
        {c.attachments.length > 0 && (
          <div className="mail-compose-attachments">
            {c.attachments.map((a) => (
              <span key={a.uid} className="mail-chip attachment" title={a.name}>
                {a.kind === 'nextcloud' ? <Cloud size={13} /> : <FileText size={13} />}
                <span className="mail-chip-name">{a.name}</span>
                {a.size ? <span className="mail-chip-size">{formatBytes(a.size)}</span> : null}
                <button
                  title={t('common:actions.remove')}
                  aria-label={t('a11y.removeName', { name: a.name })}
                  onClick={() =>
                    change((x) => void (x.attachments = x.attachments.filter((y) => y.uid !== a.uid)))
                  }
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <LinkChips links={c.links ?? NONE} encrypted={c.security.encrypt} />
        <LargeFiles
          accountId={c.accountId}
          files={big}
          limit={limit}
          encrypted={c.security.encrypt}
          onAttach={(f) => void attachAnyway(f)}
          onLinked={linked}
          onDrop={(f) => setBig((b) => b.filter((x) => x.id !== f.id))}
        />
        {c.sending && c.progress && c.progress.total > 0 && (
          <div className="mail-send-progress">
            <div className="mail-big-progress">
              <span style={{ width: `${Math.round((c.progress.sent / c.progress.total) * 100)}%` }} />
            </div>
            <span>
              {c.progress.files
                ? t('compose.uploadingAttachments', { sent: c.progress.sent, total: c.progress.total })
                : t('compose.sendingProgress', {
                    sent: formatBytes(c.progress.sent),
                    total: formatBytes(c.progress.total)
                  })}
            </span>
          </div>
        )}
        {c.error && <div className="mail-compose-error">{c.error}</div>}
        {confirm && (
          <div className="mail-compose-closing" role="alertdialog" aria-label={t('mailUx.confirm.title')}>
            <span>{t('mailUx.confirm.title')}</span>
            <button
              className="btn btn-tertiary small danger"
              onClick={() => {
                setConfirm(false)
                discardCompose(id)
              }}
            >
              {t('compose.discard')}
            </button>
            <button className="btn btn-primary small" autoFocus onClick={() => setConfirm(false)}>
              {t('mailUx.confirm.keep')}
            </button>
          </div>
        )}
        <footer className="mail-compose-foot">
          <div className="mail-send">
            <button
              className="btn btn-primary"
              disabled={c.sending}
              onClick={() => send()}
              title={t('compose.sendKey')}
            >
              <Send size={15} /> {t('common:actions.send')}
            </button>
            <button
              className="btn btn-primary mail-send-more"
              title={t('compose.sendOptions')}
              onClick={(e) => sendMenu.open(anchorFrom(e.currentTarget), true)}
            >
              <ChevronDown size={15} />
            </button>
          </div>
          <button
            className="icon-btn"
            title={t('compose.attachFiles')}
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip size={17} />
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button className="icon-btn" title={t('compose.attachFromNextcloud')} onClick={fromNextcloud}>
            <Cloud size={17} />
          </button>
          {calendarOn(c.accountId) && (
            <button className="icon-btn" title={t('compose.offerTimes')} onClick={() => setOffer(true)}>
              <CalendarClock size={17} />
            </button>
          )}
          <button
            className="icon-btn"
            title={t('compose.templates')}
            onClick={(e) => templateMenu.open(anchorFrom(e.currentTarget), true)}
          >
            <FileText size={17} />
          </button>
          <button
            className={`icon-btn${c.plain ? ' active' : ''}`}
            title={c.plain ? t('compose.withFormatting') : t('compose.plainText')}
            onClick={togglePlain}
          >
            <Type size={17} />
          </button>
          <button
            className={`icon-btn mail-security-btn${c.security.sign || c.security.encrypt ? ' active' : ''}`}
            title={t('compose.security')}
            onClick={(e) => {
              securityMenu.open(anchorFrom(e.currentTarget), true)
              const acc = accounts.find((a) => a.id === c.account)
              const identity = acc?.identities.find((i) => i.id === c.identityId) ?? acc?.identities[0]
              setKeys(null)
              if (identity)
                void backendOf(c.accountId)
                  .securityStatus(
                    identity,
                    [...c.to, ...c.cc, ...c.bcc].map((a) => a.email)
                  )
                  .then(setKeys, () => setKeys(null))
            }}
          >
            {c.security.encrypt ? (
              <Lock size={17} />
            ) : c.security.sign ? (
              <FileSignature size={17} />
            ) : (
              <LockOpen size={17} />
            )}
          </button>
          {(c.security.sign || c.security.encrypt) && (
            <span className="mail-security-chip">
              {[
                c.security.protocol === 'pgp' ? 'OpenPGP' : 'S/MIME',
                c.security.sign && t('compose.chipSigned'),
                c.security.encrypt && t('compose.chipEncrypted')
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
          <button
            className="mail-signature-pick"
            title={t('mailRead.signatures.choose')}
            aria-haspopup="menu"
            onClick={(e) => signatureMenu.open(anchorFrom(e.currentTarget), true)}
          >
            {t('mailRead.signatures.picker', {
              name:
                c.signatureId === null
                  ? t('mailRead.signatures.none')
                  : (signatures?.list.find((x) => x.id === c.signatureId)?.name ??
                    t('mailRead.signatures.firstName'))
            })}
            <ChevronDown size={13} />
          </button>
          <span className="mail-compose-spacer" />
          <button className="icon-btn" title={t('compose.saveDraftNow')} onClick={() => void saveCompose(id)}>
            <Save size={17} />
          </button>
          <button className="icon-btn" title={t('mailUx.discardTitle')} onClick={discard}>
            <Trash2 size={17} />
          </button>
        </footer>
      </div>
      {sendMenu.state && (
        <Menu anchor={sendMenu.state.anchor} onClose={sendMenu.close}>
          <MenuItem
            icon={<Clock size={18} />}
            label={t('compose.sendLater')}
            onClick={() => {
              sendMenu.close()
              sendLater()
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<Send size={18} />}
            label={t('compose.askReceipt')}
            checked={c.receipt}
            onClick={() => {
              sendMenu.close()
              change((x) => void (x.receipt = !x.receipt))
            }}
          />
        </Menu>
      )}
      {offer && (
        <OfferTimes
          accountId={c.accountId}
          people={[...c.to, ...c.cc].map((x) => x.email)}
          onClose={() => setOffer(false)}
          onInsert={(text) => {
            if (c.plain) change((x) => void (x.text = `${text}\n\n${x.text}`))
            else {
              editor.current?.focus()
              doc().execCommand('insertHTML', false, textToHtml(text))
              changed()
            }
          }}
        />
      )}
      {securityMenu.state && (
        <Menu anchor={securityMenu.state.anchor} onClose={securityMenu.close}>
          <MenuTitle>{t('compose.security')}</MenuTitle>
          {(['pgp', 'smime'] as const)
            .filter((p) => sendsFor(c.accountId, c.account)[p])
            .map((p) => (
              <MenuItem
                key={p}
                label={p === 'pgp' ? 'OpenPGP' : 'S/MIME'}
                checked={c.security.protocol === p}
                hint={keys ? (keys.sign[p] ? t('compose.yourKey') : t('compose.noKeyOfYours')) : undefined}
                onClick={() =>
                  change((x) => {
                    x.security = { ...x.security, protocol: p }
                    x.securityAuto = false
                  })
                }
              />
            ))}
          <MenuSeparator />
          <MenuItem
            icon={<FileSignature size={18} />}
            label={t('compose.sign')}
            checked={c.security.sign}
            disabled={!!keys && !keys.sign[c.security.protocol] && !c.security.sign}
            onClick={() =>
              change((x) => {
                x.security = { ...x.security, sign: !x.security.sign }
                x.securityAuto = false
              })
            }
          />
          <MenuItem
            icon={<Lock size={18} />}
            label={t('compose.encrypt')}
            checked={c.security.encrypt}
            onClick={() =>
              change((x) => {
                x.security = { ...x.security, encrypt: !x.security.encrypt }
                x.securityAuto = false
              })
            }
          />
          {keys && c.security.encrypt && keys.recipients.some((r) => !r[c.security.protocol]) && (
            <div className="mail-security-missing">
              {t('compose.noKeyFor', {
                emails: keys.recipients
                  .filter((r) => !r[c.security.protocol])
                  .map((r) => r.email)
                  .join(', ')
              })}
            </div>
          )}
        </Menu>
      )}
      {signatureMenu.state && (
        <Menu anchor={signatureMenu.state.anchor} onClose={signatureMenu.close}>
          {identity?.email && (
            <MenuTitle>{t('mailRead.signatures.menuTitle', { email: identity.email })}</MenuTitle>
          )}
          {(signatures?.list ?? NONE).map((sig) => (
            <MenuItem
              key={sig.id}
              label={sig.name}
              checked={c.signatureId === sig.id}
              onClick={() => {
                signatureMenu.close()
                putSignature(sig)
              }}
            />
          ))}
          <MenuItem
            label={t('mailRead.signatures.none')}
            checked={c.signatureId === null}
            onClick={() => {
              signatureMenu.close()
              putSignature(null)
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<Pencil size={18} />}
            label={t('mailRead.signatures.edit')}
            onClick={() => {
              signatureMenu.close()
              setApp({ modal: { type: 'settings', tab: 'mail', section: 'signatures' } })
            }}
          />
        </Menu>
      )}
      {templateMenu.state && (
        <Menu anchor={templateMenu.state.anchor} onClose={templateMenu.close}>
          {templates.length > 0 && <MenuTitle>{t('compose.insertTemplate')}</MenuTitle>}
          {templates.map((tpl) => (
            <MenuItem
              key={tpl.id}
              icon={<FileText size={18} />}
              label={tpl.name}
              onClick={() => {
                templateMenu.close()
                insertTemplate(tpl.id)
              }}
            />
          ))}
          {templates.length > 0 && <MenuSeparator />}
          <MenuItem
            icon={<Save size={18} />}
            label={t('compose.saveAsTemplate')}
            onClick={() => {
              templateMenu.close()
              saveTemplate()
            }}
          />
        </Menu>
      )}
    </div>
  )
}

/** Addresses to write to: chips, and an input with suggestions */
function RecipientRow({
  label,
  accountId,
  list,
  onChange,
  extra,
  autoFocus
}: {
  label: string
  accountId: string
  list: MailAddress[]
  onChange: (list: MailAddress[]) => void
  extra?: ReactNode
  autoFocus?: boolean
}) {
  const { t } = useTranslation(['mail', 'common'])
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const [active, setActive] = useState(0)
  const [remote, setRemote] = useState<MailAddress[]>([])
  const books = useContacts((s) => s.accounts[accountId]?.books)
  const contacts = useContacts((s) => s.accounts[accountId]?.contacts)
  // The company directories of Microsoft accounts: the people you work with, then everyone else
  const fromDirectory = useMsSuggestions(accountId, text)

  useEffect(() => {
    if (!books) void loadAddressBooks(accountId)
  }, [accountId, books])

  useEffect(() => {
    const term = text.trim()
    if (term.length < 2) {
      setRemote([])
      return
    }
    const backend = backendOf(accountId)
    if (!backend.suggest) return
    let current = true
    const timer = setTimeout(() => {
      void backend.suggest?.(term).then((r) => current && setRemote(r))
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [accountId, text])

  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase()
    if (!q) return []
    const taken = new Set(list.map((a) => a.email.toLowerCase()))
    const out: MailAddress[] = []
    const add = (a: MailAddress): void => {
      const k = a.email.toLowerCase()
      if (taken.has(k) || out.some((x) => x.email.toLowerCase() === k)) return
      out.push(a)
    }
    for (const c of searchContacts(contacts ?? contactsOf(accountId).contacts, q, 6))
      for (const e of c.emails) add({ name: c.name, email: e.value })
    // Everyone you've mailed with, from this computer: people you wrote to first
    for (const r of correspondentsFor(accountId, q, taken)) add(r)
    for (const r of recentRecipients())
      if (r.email.toLowerCase().includes(q) || r.name?.toLowerCase().includes(q)) add(r)
    for (const r of fromDirectory) add({ name: r.name, email: r.email })
    for (const r of remote) add(r)
    return out.slice(0, 8)
  }, [text, list, contacts, accountId, remote, fromDirectory])

  const commit = (input = text): boolean => {
    const found = parseAddresses(input)
    if (!found.length) return false
    onChange([
      ...list,
      ...found.filter((f) => !list.some((a) => a.email.toLowerCase() === f.email.toLowerCase()))
    ])
    setText('')
    setActive(0)
    return true
  }

  const choose = (a: MailAddress): void => {
    onChange([...list, a])
    setText('')
    setActive(0)
  }

  return (
    <div className="mail-compose-row recipients">
      <span className="mail-compose-label">{label}</span>
      <div className="mail-recipients">
        {list.map((a, i) => (
          <span
            key={`${a.email}-${i}`}
            className={`mail-chip${isEmail(a.email) ? '' : ' invalid'}`}
            title={formatAddress(a)}
          >
            <span className="mail-chip-name">{a.name || a.email}</span>
            <button
              title={t('common:actions.remove')}
              aria-label={t('a11y.removeName', { name: a.name || a.email })}
              onClick={() => onChange(list.filter((_, j) => j !== i))}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          className="mail-recipient-input"
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => {
            const v = e.target.value
            // Typed or pasted with a separator: the addresses before it are taken
            if (/[,;\n]/.test(v) && commit(v.replace(/[,;\n]\s*$/, ''))) return
            setText(v)
            setActive(0)
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false)
            if (text.trim()) commit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && suggestions.length) {
              e.preventDefault()
              setActive((a) => Math.min(suggestions.length - 1, a + 1))
            } else if (e.key === 'ArrowUp' && suggestions.length) {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if ((e.key === 'Enter' || e.key === 'Tab') && (suggestions[active] || text.trim())) {
              if (e.key === 'Tab' && !text.trim()) return
              e.preventDefault()
              if (suggestions[active]) choose(suggestions[active])
              else commit()
            } else if (e.key === 'Backspace' && !text && list.length) {
              onChange(list.slice(0, -1))
            }
          }}
        />
        {focus && suggestions.length > 0 && (
          <div className="mail-suggestions" onMouseDown={(e) => e.preventDefault()}>
            {suggestions.map((a, i) => (
              <button
                key={a.email}
                className={`mail-suggestion${i === active ? ' active' : ''}`}
                onClick={() => choose(a)}
              >
                <span className="mail-suggestion-name">{a.name || a.email}</span>
                {a.name && <span className="mail-suggestion-email">{a.email}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {extra}
    </div>
  )
}
