import { useMemo, useState } from 'react'
import {
  Archive,
  Clock,
  Code,
  Copy,
  Download,
  Folder,
  FolderInput,
  Forward,
  ListTodo,
  ListChecks,
  Mail,
  MailOpen,
  MessagesSquare,
  Paperclip,
  Printer,
  Reply,
  ReplyAll,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  CalendarPlus,
  AlarmClockOff,
  Plus,
  Check,
  Filter
} from 'lucide-react'
import type { MailFolder, MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { folderRows, labelKeyword, labelName } from '@renderer/lib/mail-folders'
import { mailKey } from '@renderer/lib/mail-threads'
import { setApp, showToast } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { followUpOnMail } from '@renderer/sync/followup'
import { laterChoices } from '@renderer/lib/time'
import { usePrefs } from '@renderer/store/prefs'
import { sendMessage } from '@renderer/sync/actions'
import {
  archive,
  backendOf,
  copyMessages,
  deleteMessages,
  folderOfMessage,
  forward,
  moveMessages,
  reply,
  setJunk,
  setLabel,
  setSeen,
  setStarred,
  snoozeMessages,
  unsnoozeMessages
} from '@renderer/sync/mail'
import { pickTime } from '@renderer/sync/messaging'
import { addTask } from '@renderer/sync/tasks'
import { useFeatureOn } from '@renderer/sync/features'
import { ruleSenders, sendersToRule } from '@renderer/sync/mail-rules'
import { Menu, MenuItem, MenuSeparator, Popover, type Anchor } from '../common/Menu'
import { dateLocale } from '@renderer/lib/locale'

// What can be done with messages: the right-click menu (and the reader's "More"), and the pickers it
// opens: a folder to move or copy to (type to filter), labels, and when a snoozed message comes back.

/** One empty list, so a selector that finds nothing returns the same value each time */
const NONE: never[] = []

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Times to snooze until: later today, tomorrow morning, the weekend, next week */
export function snoozeTimes(now = new Date()): { label: string; at: number }[] {
  const at = (days: number, hour: number): Date => {
    const d = new Date(now)
    d.setDate(d.getDate() + days)
    d.setHours(hour, 0, 0, 0)
    return d
  }
  const out: { label: string; at: number }[] = []
  const later = new Date(now.getTime() + 3 * 3600_000)
  later.setMinutes(0, 0, 0)
  if (later.getDate() === now.getDate() && later.getHours() < 21)
    out.push({ label: 'Later today', at: later.getTime() })
  out.push({ label: 'Tomorrow', at: at(1, 8).getTime() })
  const toSaturday = (6 - now.getDay() + 7) % 7 || 7
  if (now.getDay() !== 5 && now.getDay() !== 6)
    out.push({ label: 'This weekend', at: at(toSaturday, 9).getTime() })
  const toMonday = (8 - now.getDay()) % 7 || 7
  out.push({ label: 'Next week', at: at(toMonday, 8).getTime() })
  return out
}

const short = (at: number): string =>
  new Date(at).toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })

export function SnoozePicker({
  anchor,
  onPick,
  onClose
}: {
  anchor: Anchor
  onPick: (at: number) => void
  onClose: () => void
}) {
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {snoozeTimes().map((t) => (
        <MenuItem
          key={t.label}
          icon={<Clock size={18} />}
          label={t.label}
          hint={short(t.at)}
          onClick={() => {
            onClose()
            onPick(t.at)
          }}
        />
      ))}
      <MenuSeparator />
      <MenuItem
        icon={<Clock size={18} />}
        label="Choose a time…"
        onClick={() => {
          onClose()
          pickTime('Snooze until', 'Snooze', Math.floor(Date.now() / 1000) + 86_400, (unix) =>
            onPick(unix * 1000)
          )
        }}
      />
    </Menu>
  )
}

/** A folder of an account to move or copy to, found by typing part of its name */
export function FolderPicker({
  accountId,
  account,
  anchor,
  title,
  exclude,
  onPick,
  onClose
}: {
  accountId: string
  account: string
  anchor: Anchor
  title: string
  exclude?: string
  onPick: (f: MailFolder) => void
  onClose: () => void
}) {
  const folders = useMail((s) => s.accounts[accountId]?.folders[account] ?? NONE)
  const [filter, setFilter] = useState('')
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return folderRows(folders).filter(
      (r) => r.folder.selectable && r.folder.id !== exclude && (!q || r.folder.path.toLowerCase().includes(q))
    )
  }, [folders, filter, exclude])
  return (
    <Popover anchor={anchor} onClose={onClose} className="popover menu mail-picker">
      <div className="menu-title">{title}</div>
      <input
        className="input mail-picker-filter"
        autoFocus
        placeholder="Type to filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && rows[0]) {
            onClose()
            onPick(rows[0].folder)
          }
        }}
      />
      <div className="mail-picker-list">
        {rows.map((r) => (
          <button
            key={r.folder.id}
            className="menu-item"
            style={{ paddingLeft: 12 + (filter ? 0 : r.depth * 14) }}
            onClick={() => {
              onClose()
              onPick(r.folder)
            }}
          >
            <Folder size={16} />
            <span>{filter ? r.folder.path : r.name}</span>
          </button>
        ))}
        {!rows.length && <div className="mail-picker-none">No folder matches</div>}
      </div>
    </Popover>
  )
}

/** Labels on the messages: tick to add or remove, or make a new one */
export function LabelPicker({
  accountId,
  anchor,
  messages,
  onClose
}: {
  accountId: string
  anchor: Anchor
  messages: MailSummary[]
  onClose: () => void
}) {
  const backend = useMail((s) => s.accounts[accountId]?.backend)
  const imapLabels = usePrefs((s) => s.mailLabels[accountId] ?? NONE)
  const [name, setName] = useState('')
  const known =
    backend === 'imap'
      ? [
          ...new Set([
            '$label1',
            '$label2',
            '$label3',
            '$label4',
            '$label5',
            ...imapLabels,
            ...messages.flatMap((m) => m.labels)
          ])
        ]
      : [...new Set([...ncTagNames.keys(), ...messages.flatMap((m) => m.labels)])]
  const display = (l: string): string => ncTagNames.get(l) ?? labelName(l)
  const add = (): void => {
    const n = name.trim()
    if (!n) return
    onClose()
    const existing = known.find((l) => display(l).toLowerCase() === n.toLowerCase())
    void setLabel(accountId, messages, existing ?? (backend === 'imap' ? labelKeyword(n) : n), true)
  }
  return (
    <Popover anchor={anchor} onClose={onClose} className="popover menu mail-picker">
      <div className="menu-title">Labels</div>
      <div className="mail-picker-list">
        {known.map((l) => {
          const all = messages.every((m) => m.labels.includes(l))
          return (
            <button
              key={l}
              className="menu-item"
              onClick={() => {
                onClose()
                void setLabel(accountId, messages, l, !all)
              }}
            >
              <Tag size={16} />
              <span>{display(l)}</span>
              {all && <Check size={16} className="menu-check" />}
            </button>
          )
        })}
      </div>
      <div className="mail-picker-new">
        <input
          className="input"
          placeholder="New label"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="icon-btn" title="Add" disabled={!name.trim()} onClick={add}>
          <Plus size={16} />
        </button>
      </div>
    </Popover>
  )
}

/** The text of a message for elsewhere (a task, an event, a conversation) */
async function messageText(accountId: string, m: MailSummary): Promise<string> {
  const read = useMail.getState().accounts[accountId]?.open?.read[mailKey(m)]?.body
  const body = read ?? (await backendOf(accountId).body(m, false))
  return body.text.trim()
}

const fromLine = (m: MailSummary): string =>
  m.from.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ')

export async function createTask(accountId: string, m: MailSummary): Promise<void> {
  const text = await messageText(accountId, m).catch(() => '')
  await addTask(accountId, {
    title: m.subject || '(no subject)',
    description: `From ${fromLine(m)}, ${new Date(m.date).toLocaleString(dateLocale())}\n\n${text.slice(0, 2000)}`
  })
}

export async function createEvent(accountId: string, m: MailSummary): Promise<void> {
  const text = await messageText(accountId, m).catch(() => '')
  setApp({
    modal: {
      type: 'event-edit',
      accountId,
      template: {
        title: m.subject || '(no subject)',
        location: '',
        description: `From ${fromLine(m)}\n\n${text.slice(0, 2000)}`,
        reminder: null,
        attendees: []
      }
    }
  })
}

export function shareToTalk(accountId: string, m: MailSummary): void {
  setApp({
    modal: {
      type: 'pick-conversation',
      accountId,
      title: `Share “${m.subject || 'the message'}”`,
      placeholder: 'Share in…',
      onPick: async (token, name) => {
        try {
          const text = await messageText(accountId, m).catch(() => '')
          // An @ in the mail mustn't mention anyone in the conversation
          const safe = (s: string): string => s.replace(/@/g, '＠')
          const excerpt = text.length > 600 ? `${text.slice(0, 600)}…` : text
          await sendMessage(
            accountId,
            token,
            `**${safe(m.subject || '(no subject)')}**\nFrom ${safe(fromLine(m))}\n\n${safe(excerpt)}`
          )
          showToast(`Shared in ${name}`)
        } catch (err) {
          showToast(`It couldn’t be shared: ${errorText(err)}`, 'error')
          return false
        }
      }
    }
  })
}

/** The message as it came, with its headers, in a window of its own */
export async function viewSource(accountId: string, m: MailSummary): Promise<void> {
  try {
    const text = await window.hubbub.mail.source(accountId, backendOf(accountId).source(m))
    useMail.setState((s) => void (s.source = { subject: m.subject, text }))
  } catch (err) {
    showToast(`The message couldn’t be read: ${errorText(err)}`, 'error')
  }
}

export async function saveEml(accountId: string, m: MailSummary): Promise<void> {
  try {
    await window.hubbub.mail.saveEml(accountId, backendOf(accountId).source(m), m.subject || 'message')
    showToast('Saved in Downloads')
  } catch (err) {
    showToast(`It couldn’t be saved: ${errorText(err)}`, 'error')
  }
}

/** Prints a message (its header and text) */
export async function printMessage(accountId: string, m: MailSummary): Promise<void> {
  const read = useMail.getState().accounts[accountId]?.open?.read[mailKey(m)]?.body
  const body = read ?? (await backendOf(accountId).body(m, false))
  const esc = (s: string): string =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
  const line = (k: string, v: string): string => (v ? `<div><b>${k}:</b> ${esc(v)}</div>` : '')
  const addresses = (l: { name?: string; email: string }[]): string =>
    l.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ')
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>body{font:13px/1.5 -apple-system,'Segoe UI',sans-serif;color:#000}h1{font-size:18px}.head{border-bottom:1px solid #999;padding-bottom:8px;margin-bottom:12px}img{max-width:100%}</style></head>
<body><div class="head"><h1>${esc(m.subject || '(no subject)')}</h1>${line('From', addresses(m.from))}${line('To', addresses(m.to))}${line('Cc', addresses(m.cc))}${line('Date', new Date(m.date).toLocaleString(dateLocale()))}</div>${body.html}</body></html>`
  frame.onload = () => {
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 1000)
  }
  document.body.appendChild(frame)
}

type Picker = { kind: 'move' | 'copy' | 'label' | 'snooze'; anchor: Anchor } | null

/** The menu for messages: on a row (for the selection) or the reader's "More" */
export function MessageMenu({
  accountId,
  anchor,
  messages,
  listAddress,
  onClose
}: {
  accountId: string
  anchor: Anchor
  messages: MailSummary[]
  /** The mailing list's address, when known (Reply to list) */
  listAddress?: string
  onClose: () => void
}) {
  const [picker, setPicker] = useState<Picker>(null)
  const tasksOn = useFeatureOn('calendar')
  const followUpOn = useFeatureOn('followup')
  const backend = useMail((s) => s.accounts[accountId]?.backend)
  const first = messages[0]
  if (!first) return null
  const one = messages.length === 1
  const folder = folderOfMessage(accountId, first)
  const unread = messages.some((m) => !m.seen)
  const starred = messages.every((m) => m.flagged)
  const sameAccount = messages.every((m) => m.account === first.account)
  // Who sent them (not you), for a mail rule
  const senders = ruleSenders(accountId, messages)
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const openPicker = (kind: NonNullable<Picker>['kind']) => () => setPicker({ kind, anchor })

  if (picker?.kind === 'move' || picker?.kind === 'copy')
    return (
      <FolderPicker
        accountId={accountId}
        account={first.account}
        anchor={picker.anchor}
        title={picker.kind === 'move' ? 'Move to' : 'Copy to'}
        exclude={picker.kind === 'move' ? first.folder : undefined}
        onClose={onClose}
        onPick={(f) =>
          void (picker.kind === 'move'
            ? moveMessages(accountId, messages, f)
            : copyMessages(accountId, messages, f))
        }
      />
    )
  if (picker?.kind === 'label')
    return <LabelPicker accountId={accountId} anchor={picker.anchor} messages={messages} onClose={onClose} />
  if (picker?.kind === 'snooze')
    return (
      <SnoozePicker
        anchor={picker.anchor}
        onClose={onClose}
        onPick={(at) => void snoozeMessages(accountId, messages, at)}
      />
    )

  return (
    <Menu anchor={anchor} onClose={onClose}>
      {one && (
        <>
          <MenuItem
            icon={<Reply size={18} />}
            label="Reply"
            hint="R"
            onClick={run(() => void reply(accountId, first, 'reply'))}
          />
          <MenuItem
            icon={<ReplyAll size={18} />}
            label="Reply all"
            hint="A"
            onClick={run(() => void reply(accountId, first, 'all'))}
          />
          {listAddress && (
            <MenuItem
              icon={<MessagesSquare size={18} />}
              label="Reply to list"
              hint="L"
              onClick={run(() => void reply(accountId, first, 'list'))}
            />
          )}
          <MenuItem
            icon={<Forward size={18} />}
            label="Forward"
            hint="F"
            onClick={run(() => void forward(accountId, messages))}
          />
        </>
      )}
      <MenuItem
        icon={<Paperclip size={18} />}
        label={one ? 'Forward as attachment' : `Forward ${messages.length} as attachments`}
        onClick={run(() => void forward(accountId, messages, true))}
      />
      <MenuSeparator />
      <MenuItem
        icon={unread ? <MailOpen size={18} /> : <Mail size={18} />}
        label={unread ? 'Mark as read' : 'Mark as unread'}
        hint="U"
        onClick={run(() => void setSeen(accountId, messages, unread))}
      />
      <MenuItem
        icon={<Star size={18} />}
        label={starred ? 'Unstar' : 'Star'}
        hint="S"
        onClick={run(() => void setStarred(accountId, messages, !starred))}
      />
      {sameAccount && <MenuItem icon={<Tag size={18} />} label="Labels…" onClick={openPicker('label')} />}
      {folder?.role === 'snoozed' ? (
        <MenuItem
          icon={<AlarmClockOff size={18} />}
          label="Unsnooze"
          onClick={run(() => void unsnoozeMessages(accountId, messages))}
        />
      ) : (
        <MenuItem icon={<Clock size={18} />} label="Snooze…" onClick={openPicker('snooze')} />
      )}
      <MenuSeparator />
      {sameAccount && (
        <MenuItem icon={<FolderInput size={18} />} label="Move to…" onClick={openPicker('move')} />
      )}
      {sameAccount && backend === 'imap' && (
        <MenuItem icon={<Copy size={18} />} label="Copy to…" onClick={openPicker('copy')} />
      )}
      {folder?.role !== 'archive' && (
        <MenuItem
          icon={<Archive size={18} />}
          label="Archive"
          hint="E"
          onClick={run(() => void archive(accountId, messages))}
        />
      )}
      {folder?.role === 'junk' ? (
        <MenuItem
          icon={<ShieldCheck size={18} />}
          label="Not junk"
          onClick={run(() => void setJunk(accountId, messages, false))}
        />
      ) : (
        <MenuItem
          icon={<ShieldAlert size={18} />}
          label="Report as junk"
          hint="!"
          onClick={run(() => void setJunk(accountId, messages, true))}
        />
      )}
      {senders.length > 0 && (
        <MenuItem
          icon={<Filter size={18} />}
          label={senders.length === 1 ? 'Add sender to a mail rule…' : 'Add senders to a mail rule…'}
          onClick={run(() => sendersToRule(accountId, messages))}
        />
      )}
      {one && (
        <>
          <MenuSeparator />
          {tasksOn && (
            <MenuItem
              icon={<ListTodo size={18} />}
              label="Create a task"
              onClick={run(() => void createTask(accountId, first))}
            />
          )}
          {tasksOn && (
            <MenuItem
              icon={<CalendarPlus size={18} />}
              label="Create an event"
              onClick={run(() => void createEvent(accountId, first))}
            />
          )}
          <MenuItem
            icon={<MessagesSquare size={18} />}
            label="Share to a conversation…"
            onClick={run(() => shareToTalk(accountId, first))}
          />
          {followUpOn && (
            <MenuItem
              icon={<ListChecks size={18} />}
              label="Follow up on this…"
              onClick={run(() =>
                pickTime(
                  'Follow up on this',
                  'Add to Follow up',
                  laterChoices()[3].at,
                  (at) => void followUpOnMail(accountId, first, at * 1000)
                )
              )}
            />
          )}
          <MenuItem
            icon={<MessagesSquare size={18} />}
            label="Discuss in chat…"
            onClick={run(() => {
              // The whole conversation when it's the one open
              const open = useMail.getState().accounts[accountId]?.open?.messages
              const thread = open?.some((m) => mailKey(m) === mailKey(first)) ? open : [first]
              useMail.setState((s) => void (s.discuss = { accountId, messages: thread }))
            })}
          />
          <MenuSeparator />
          <MenuItem
            icon={<Code size={18} />}
            label="View source"
            onClick={run(() => void viewSource(accountId, first))}
          />
          <MenuItem
            icon={<Download size={18} />}
            label="Download .eml"
            onClick={run(() => void saveEml(accountId, first))}
          />
          <MenuItem
            icon={<Printer size={18} />}
            label="Print…"
            onClick={run(() => void printMessage(accountId, first))}
          />
        </>
      )}
      <MenuSeparator />
      <MenuItem
        icon={<Trash2 size={18} />}
        danger
        label={folder?.role === 'trash' ? 'Delete for good…' : 'Delete'}
        hint="#"
        onClick={run(() => void deleteMessages(accountId, messages))}
      />
    </Menu>
  )
}
