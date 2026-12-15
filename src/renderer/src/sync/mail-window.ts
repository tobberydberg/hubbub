import type { MailSummary } from '@shared/mail'
import { markReadDelay, startReadTimer } from '@renderer/lib/mail-mark-read'
import { imagesTrusted } from '@renderer/lib/mail-trust'
import { mailKey, type Conversation } from '@renderer/lib/mail-threads'
import { updateMail, useMail } from '@renderer/store/mail'
import { mailWindow, updateMailWindow, useMailWindows } from '@renderer/store/mail-windows'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf, folderOfMessage, listRows, loadList, setSeen } from './mail'
import { NeedsConnection } from './offline'

// Reading a message in a window of its own (components/mail/MessageWindow.tsx): the conversation is read
// for the window, apart from Mail's reader, so several can be open at once and Mail goes on meanwhile. It's
// marked read as in Mail (Settings → Mail → Reading), counting while its window is in front.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The windows' documents, to tell whether one is in front */
const docs = new Map<string, Document>()
const stops = new Map<string, () => void>()

export function windowShown(id: string, doc: Document | null): void {
  if (doc) docs.set(id, doc)
  else docs.delete(id)
}

/** Opens a conversation in a window of its own (or brings its window to the front) */
export function openMessageWindow(accountId: string, conv: Conversation): void {
  const have = useMailWindows
    .getState()
    .windows.find((w) => w.accountId === accountId && w.open.key === conv.key)
  if (have) return updateMailWindow(have.id, (w) => void w.focus++)
  const messages = conv.messages.slice().sort((a, b) => a.date - b.date)
  const latest = messages[messages.length - 1]
  if (!latest) return
  const expanded = messages.filter((x) => x === latest || !x.seen).map(mailKey)
  const id = crypto.randomUUID().slice(0, 12)
  const opened = conv.messages.find((m) => mailKey(m) === conv.key) ?? latest
  useMailWindows.setState((s) => {
    s.windows.push({
      id,
      accountId,
      account: opened.account,
      folder: opened.folder,
      open: { key: conv.key, messages, read: {}, expanded },
      focus: 0
    })
  })
  for (const x of messages) if (expanded.includes(mailKey(x))) void windowLoadBody(id, x)
  void loadThread(id, latest)
  markWhenRead(
    id,
    messages.filter((x) => !x.seen && !x.draft)
  )
}

/** A row chosen in the list without opening it (with the reader off) */
export function selectOnly(accountId: string, key: string): void {
  updateMail(accountId, (m) => {
    m.selected = [key]
    m.anchor = key
    m.open = null
  })
}

/** With the reader off: the next or previous row chosen (J/K), not opened */
export function stepSelect(accountId: string, by: 1 | -1): void {
  const rows = listRows(accountId)
  const m = useMail.getState().accounts[accountId]
  const at = rows.findIndex((r) => r.key === (m?.anchor ?? m?.selected[0]))
  const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + by))]
  if (!next) return
  selectOnly(accountId, next.key)
  document.getElementById(`mail-row-${encodeURIComponent(next.key)}`)?.scrollIntoView({ block: 'nearest' })
  if (at >= rows.length - 5) void loadList(accountId, true)
}

/** With the reader off: the row chosen opens in its window (Enter) */
export function openSelected(accountId: string): void {
  const m = useMail.getState().accounts[accountId]
  const key = m?.anchor ?? m?.selected[0]
  const row = listRows(accountId).find((r) => r.key === key)
  if (row) openMessageWindow(accountId, row)
}

export function closeMessageWindow(id: string): void {
  stops.get(id)?.()
  stops.delete(id)
  docs.delete(id)
  useMailWindows.setState((s) => {
    s.windows = s.windows.filter((w) => w.id !== id)
  })
}

/** Messages moved or deleted from a window: taken out of it, and the window closes once none is left there */
export function windowDropped(id: string, ms: MailSummary[]): void {
  const keys = new Set(ms.map(mailKey))
  updateMailWindow(id, (w) => {
    w.open.messages = w.open.messages.filter((m) => !keys.has(mailKey(m)))
  })
  const win = mailWindow(id)
  if (win && !win.open.messages.some((m) => m.account === win.account && m.folder === win.folder))
    closeMessageWindow(id)
}

async function loadThread(id: string, latest: MailSummary): Promise<void> {
  const win = mailWindow(id)
  if (!win) return
  try {
    const thread = await backendOf(win.accountId).thread(latest)
    updateMailWindow(id, (w) => {
      const byId = new Map<string, MailSummary>()
      for (const x of [...thread, ...w.open.messages]) byId.set(x.messageId ?? mailKey(x), x)
      w.open.messages = [...byId.values()].sort((a, b) => a.date - b.date)
    })
  } catch {
    // What was in the list is enough
  }
}

/** Reads a message's text in a window (pictures from the internet when trusted or asked for) */
export async function windowLoadBody(id: string, m: MailSummary, remote?: boolean): Promise<void> {
  const win = mailWindow(id)
  if (!win) return
  const key = mailKey(m)
  const load =
    remote ??
    (folderOfMessage(win.accountId, m)?.role !== 'junk' &&
      imagesTrusted(usePrefs.getState().mailTrustedImages, m.from[0]?.email))
  updateMailWindow(id, (w) => {
    w.open.read[key] = { ...w.open.read[key], loading: true, remote: load, error: undefined }
  })
  try {
    const body = await backendOf(win.accountId).body(m, load)
    updateMailWindow(id, (w) => void (w.open.read[key] = { body, loading: false, remote: load }))
  } catch (err) {
    updateMailWindow(id, (w) => {
      w.open.read[key] = {
        loading: false,
        remote: load,
        error: errorText(err),
        ...(err instanceof NeedsConnection ? { offline: true } : {})
      }
    })
  }
}

export function windowToggle(id: string, m: MailSummary): void {
  const key = mailKey(m)
  let open = false
  updateMailWindow(id, (w) => {
    open = !w.open.expanded.includes(key)
    w.open.expanded = open ? [...w.open.expanded, key] : w.open.expanded.filter((k) => k !== key)
  })
  if (open && !mailWindow(id)?.open.read[key]?.body) void windowLoadBody(id, m)
}

/** Pictures from the internet for this message (and from now on for a sender or domain, as in Mail) */
export function windowAllowImages(id: string, m: MailSummary, always?: 'sender' | 'domain'): void {
  const win = mailWindow(id)
  if (!win) return
  const email = m.from[0]?.email?.toLowerCase()
  if (always && email) {
    const entry = always === 'domain' ? `@${email.split('@')[1]}` : email
    const prefs = usePrefs.getState()
    if (!prefs.mailTrustedImages.includes(entry))
      prefs.set({ mailTrustedImages: [...prefs.mailTrustedImages, entry] })
  }
  void windowLoadBody(id, m, true)
}

function markWhenRead(id: string, unseen: MailSummary[]): void {
  const delay = markReadDelay(usePrefs.getState().mailMarkRead)
  if (delay === null || !unseen.length) return
  const mark = (): void => {
    const win = mailWindow(id)
    if (!win) return
    const keys = new Set(unseen.map(mailKey))
    const still = win.open.messages.filter((x) => keys.has(mailKey(x)) && !x.seen)
    if (!still.length) return
    void setSeen(win.accountId, still, true, true)
    updateMailWindow(id, (w) => {
      for (const x of w.open.messages) if (keys.has(mailKey(x))) x.seen = true
    })
  }
  if (!delay) return mark()
  stops.set(
    id,
    startReadTimer({
      delay,
      gone: () => !mailWindow(id),
      counting: () => !!docs.get(id)?.hasFocus(),
      done: mark
    })
  )
}

// Changes made in Mail (read, starred, labels) show in the windows too
useMail.subscribe((s, before) => {
  const windows = useMailWindows.getState().windows
  if (!windows.length) return
  for (const w of windows) {
    const now = s.accounts[w.accountId]
    if (!now || now === before.accounts[w.accountId]) continue
    const known = new Map(
      [...(now.list?.messages ?? []), ...(now.open?.messages ?? [])].map((x) => [mailKey(x), x])
    )
    const changed = w.open.messages.some((x) => {
      const y = known.get(mailKey(x))
      return y && (y.seen !== x.seen || y.flagged !== x.flagged || y.labels.join() !== x.labels.join())
    })
    if (!changed) continue
    updateMailWindow(w.id, (win) => {
      for (const x of win.open.messages) {
        const y = known.get(mailKey(x))
        if (!y) continue
        x.seen = y.seen
        x.flagged = y.flagged
        x.labels = [...y.labels]
        x.answered = y.answered
        x.forwarded = y.forwarded
      }
    })
  }
})
