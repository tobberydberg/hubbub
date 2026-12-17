import { useContext, useMemo, useState } from 'react'
import {
  FileText,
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
  Filter,
  Ban,
  Bell,
  BellOff,
  MoreHorizontal,
  Share2
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isAddedMail, type MailFolder, type MailSummary } from '@shared/mail'
import { ncTagNames } from '@renderer/api/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { folderRows, labelKeyword } from '@renderer/lib/mail-folders'
import { mailKey } from '@renderer/lib/mail-threads'
import { rawHeaders } from '@renderer/lib/mail-headers'
import { setApp, showToast } from '@renderer/store/app'
import { useMail } from '@renderer/store/mail'
import { followUpOnMail } from '@renderer/sync/followup'
import { laterChoices } from '@renderer/lib/time'
import { usePrefs } from '@renderer/store/prefs'
import { useMailLabels } from '@renderer/store/mail-labels'
import { loadLabels, useLabelColors, useLabelDisplay } from '@renderer/sync/mail-labels'
import { sendMessage } from '@renderer/sync/actions'
import {
  archive,
  backendOf,
  composeNextInWindow,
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
import { mailServerKey } from '@renderer/sync/mail-added'
import { pickTime } from '@renderer/sync/messaging'
import { addTask } from '@renderer/sync/tasks'
import { useFeatureOn, useHasTalk } from '@renderer/sync/features'
import { ruleSenders, sendersToRule } from '@renderer/sync/mail-rules'
import { blockOf, blockSender, unblockSender } from '@renderer/sync/mail-block'
import { windowDropped } from '@renderer/sync/mail-window'
import { isMuted, muteConversations } from '@renderer/sync/mail-mute'
import { ReaderOpsContext } from './reader-ops'
import { domainOf } from '@renderer/lib/mail-block'
import { Menu, MenuItem, MenuSeparator, MenuSub, Popover, type Anchor } from '../common/Menu'
import { LabelDot } from './LabelChips'
import { dateLocale } from '@renderer/lib/locale'
import { t } from '@renderer/i18n'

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
    out.push({ label: t('mail:snooze.laterToday'), at: later.getTime() })
  out.push({ label: t('mail:snooze.tomorrow'), at: at(1, 8).getTime() })
  const toSaturday = (6 - now.getDay() + 7) % 7 || 7
  if (now.getDay() !== 5 && now.getDay() !== 6)
    out.push({ label: t('mail:snooze.weekend'), at: at(toSaturday, 9).getTime() })
  const toMonday = (8 - now.getDay()) % 7 || 7
  out.push({ label: t('mail:snooze.nextWeek'), at: at(toMonday, 8).getTime() })
  return out
}

const short = (at: number): string =>
  new Date(at).toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })

/** When snoozed messages come back: the times, and a date and time to pick (in a menu, or a submenu) */
function SnoozeItems({ onPick, onClose }: { onPick: (at: number) => void; onClose: () => void }) {
  const { t } = useTranslation('mail')
  return (
    <>
      {snoozeTimes().map((s) => (
        <MenuItem
          key={s.label}
          icon={<Clock size={18} />}
          label={s.label}
          hint={short(s.at)}
          onClick={() => {
            onClose()
            onPick(s.at)
          }}
        />
      ))}
      <MenuSeparator />
      <MenuItem
        icon={<Clock size={18} />}
        label={t('snooze.chooseTime')}
        onClick={() => {
          onClose()
          pickTime(t('snooze.until'), t('snooze.snooze'), Math.floor(Date.now() / 1000) + 86_400, (unix) =>
            onPick(unix * 1000)
          )
        }}
      />
    </>
  )
}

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
      <SnoozeItems onPick={onPick} onClose={onClose} />
    </Menu>
  )
}

interface FolderProps {
  accountId: string
  account: string
  exclude?: string
  onPick: (f: MailFolder) => void
  onClose: () => void
}

/** The folders of an account, found by typing part of a name (in a menu, or a submenu) */
function FolderItems({ accountId, account, exclude, onPick, onClose }: FolderProps) {
  const { t } = useTranslation('mail')
  const folders = useMail((s) => s.accounts[accountId]?.folders[account] ?? NONE)
  const [filter, setFilter] = useState('')
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return folderRows(folders).filter(
      (r) => r.folder.selectable && r.folder.id !== exclude && (!q || r.folder.path.toLowerCase().includes(q))
    )
  }, [folders, filter, exclude])
  return (
    <>
      <input
        className="input mail-picker-filter"
        placeholder={t('picker.filter')}
        aria-label={t('picker.filter')}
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
            role="menuitem"
            tabIndex={-1}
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
        {!rows.length && <div className="mail-picker-none">{t('picker.noFolder')}</div>}
      </div>
    </>
  )
}

/** A folder of an account to move or copy to, found by typing part of its name */
export function FolderPicker({ anchor, title, ...props }: FolderProps & { anchor: Anchor; title: string }) {
  return (
    <Popover anchor={anchor} onClose={props.onClose} className="popover menu mail-picker" role="menu">
      <div className="menu-title">{title}</div>
      <FolderItems {...props} />
    </Popover>
  )
}

interface LabelProps {
  accountId: string
  messages: MailSummary[]
  onClose: () => void
}

/**
 * Labels on the messages: type to find one or make a new one, tick to add or remove; each in its colour;
 * and a way to Settings → Mail → Labels (in a menu, or a submenu)
 */
function LabelItems({ accountId, messages, onClose }: LabelProps) {
  const { t } = useTranslation(['mail', 'common'])
  const backend = useMail((s) => s.accounts[accountId]?.backend)
  const account = messages[0]?.account ?? ''
  // (an added mail account's under its own id)
  const imapLabels = usePrefs((s) => s.mailLabels[mailServerKey(accountId, account)] ?? NONE)
  const set = useMailLabels((s) => s.sets[accountId]?.[account])
  const colorOf = useLabelColors(accountId)
  const [name, setName] = useState('')
  const microsoft = isMsMail(account)
  const display = useLabelDisplay()
  const nameOf = (l: string): string => display(account, l)
  const known = [
    ...new Set([
      ...(set?.labels.map((l) => l.keyword) ?? []),
      // Until the server has said (and the labels every mail program shares)
      ...(microsoft
        ? []
        : backend === 'imap' || isAddedMail(account)
          ? ['$label1', '$label2', '$label3', '$label4', '$label5', ...imapLabels]
          : ncTagNames.keys()),
      ...messages.flatMap((m) => m.labels)
    ])
  ]
  const q = name.trim().toLowerCase()
  const shown = known.filter((l) => !q || nameOf(l).toLowerCase().includes(q) || l.toLowerCase().includes(q))
  // (typed as shown, or as its keyword: "Project Y" or "Project_Y")
  const exact = known.find((l) => nameOf(l).toLowerCase() === q || l.toLowerCase() === q)
  const toggle = (l: string): void => {
    onClose()
    void setLabel(accountId, messages, l, !messages.every((m) => m.labels.includes(l)))
  }
  const add = (): void => {
    const n = name.trim()
    if (!n) return
    if (exact) return toggle(exact)
    onClose()
    void setLabel(accountId, messages, !microsoft && backend === 'imap' ? labelKeyword(n) : n, true).then(
      () => loadLabels(accountId, true)
    )
  }
  return (
    <>
      <input
        className="input mail-picker-filter"
        placeholder={t('labelUx.find')}
        aria-label={t('labelUx.find')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          if (shown.length === 1 && !exact && q) toggle(shown[0])
          else add()
        }}
      />
      <div className="mail-picker-list">
        {shown.map((l) => {
          const all = messages.every((m) => m.labels.includes(l))
          return (
            <button
              key={l}
              className="menu-item mail-picker-label"
              role="menuitemcheckbox"
              aria-checked={all}
              tabIndex={-1}
              onClick={() => toggle(l)}
            >
              <span className={`mail-picker-tick${all ? ' on' : ''}`}>
                {all && <Check size={12} strokeWidth={3} />}
              </span>
              <LabelDot color={colorOf(account, l)} />
              <span>{nameOf(l)}</span>
            </button>
          )
        })}
        {q && !exact && (
          <button className="menu-item" role="menuitem" tabIndex={-1} onClick={add}>
            <Plus size={16} />
            <span>{t('labelUx.create', { name: name.trim() })}</span>
          </button>
        )}
        {!shown.length && !q && <div className="mail-picker-none">{t('labelUx.none')}</div>}
      </div>
      <MenuSeparator />
      <button
        className="menu-item"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          onClose()
          setApp({ modal: { type: 'settings', tab: 'mail', section: 'labels' } })
        }}
      >
        <Tag size={16} />
        <span>{t('labelUx.manage')}</span>
      </button>
    </>
  )
}

/** The labels on messages, in a popover of their own (the list's toolbar) */
export function LabelPicker({ anchor, ...props }: LabelProps & { anchor: Anchor }) {
  const { t } = useTranslation('mail')
  return (
    <Popover anchor={anchor} onClose={props.onClose} className="popover menu mail-picker" role="menu">
      <div className="menu-title">{t('sidebar.labels')}</div>
      <LabelItems {...props} />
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
    title: m.subject || t('mail:message.noSubject'),
    description: `${t('mail:menu.fromAt', { from: fromLine(m), date: new Date(m.date).toLocaleString(dateLocale()) })}\n\n${text.slice(0, 2000)}`
  })
}

export async function createEvent(accountId: string, m: MailSummary): Promise<void> {
  const text = await messageText(accountId, m).catch(() => '')
  setApp({
    modal: {
      type: 'event-edit',
      accountId,
      template: {
        title: m.subject || t('mail:message.noSubject'),
        location: '',
        description: `${t('mail:menu.from', { from: fromLine(m) })}\n\n${text.slice(0, 2000)}`,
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
      title: m.subject ? t('mail:menu.shareTitle', { subject: m.subject }) : t('mail:menu.shareTitleMessage'),
      placeholder: t('mail:menu.shareIn'),
      onPick: async (token, name) => {
        try {
          const text = await messageText(accountId, m).catch(() => '')
          // An @ in the mail mustn't mention anyone in the conversation
          const safe = (s: string): string => s.replace(/@/g, '＠')
          const excerpt = text.length > 600 ? `${text.slice(0, 600)}…` : text
          await sendMessage(
            accountId,
            token,
            `**${safe(m.subject || t('mail:message.noSubject'))}**\n${t('mail:menu.from', { from: safe(fromLine(m)) })}\n\n${safe(excerpt)}`
          )
          showToast(t('mail:menu.sharedIn', { name }))
        } catch (err) {
          showToast(t('mail:menu.shareFailed', { error: errorText(err) }), 'error')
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
    showToast(t('mail:menu.sourceFailed', { error: errorText(err) }), 'error')
  }
}

/** The message's header lines as they came, all of them (Show all headers) */
export async function showHeaders(accountId: string, m: MailSummary): Promise<void> {
  try {
    const text = await window.hubbub.mail.source(accountId, backendOf(accountId).source(m))
    useMail.setState((s) => void (s.source = { subject: m.subject, text: rawHeaders(text), headers: true }))
  } catch (err) {
    showToast(t('mail:menu.sourceFailed', { error: errorText(err) }), 'error')
  }
}

export async function saveEml(accountId: string, m: MailSummary): Promise<void> {
  try {
    await window.hubbub.mail.saveEml(
      accountId,
      backendOf(accountId).source(m),
      m.subject || t('mail:menu.emlName')
    )
    showToast(t('mail:menu.savedInDownloads'))
  } catch (err) {
    showToast(t('mail:menu.saveFailed', { error: errorText(err) }), 'error')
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
<body><div class="head"><h1>${esc(m.subject || t('mail:message.noSubject'))}</h1>${line(t('mail:print.from'), addresses(m.from))}${line(t('mail:print.to'), addresses(m.to))}${line(t('mail:print.cc'), addresses(m.cc))}${line(t('mail:print.date'), new Date(m.date).toLocaleString(dateLocale()))}</div>${body.html}</body></html>`
  frame.onload = () => {
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 1000)
  }
  document.body.appendChild(frame)
}

/**
 * The menu for messages: on a row (for the selection, or a mail in an unfolded conversation) or the
 * reader's "More". The everyday actions at the top, Labels, Snooze and Move to as submenus beside it; the
 * rest in three submenus (Share and create, Junk and blocking, More, which has Copy to).
 */
export function MessageMenu({
  accountId,
  anchor,
  messages,
  single,
  listAddress,
  conversation,
  onClose
}: {
  accountId: string
  anchor: Anchor
  messages: MailSummary[]
  /**
   * The message what's done with one message (reply, forward, a task…) is done with, when `messages` are a
   * whole conversation: its newest. Without it, only when `messages` is one.
   */
  single?: MailSummary
  /** The whole conversation, when the menu is for one of its messages (the reader's, a line in the list) */
  conversation?: MailSummary[]
  /** The mailing list's address, when known (Reply to list) */
  listAddress?: string
  onClose: () => void
}) {
  const { t } = useTranslation('mail')
  const talk = useHasTalk(accountId)
  const tasksOn = useFeatureOn('calendar')
  const followUpOn = useFeatureOn('followup')
  const backend = useMail((s) => s.accounts[accountId]?.backend)
  // In a message's own window: what's moved away leaves it
  const win = useContext(ReaderOpsContext)?.win
  const first = messages[0]
  if (!first) return null
  const one = messages.length === 1
  // The message the actions for one message are for
  const target = single ?? (one ? first : undefined)
  const folder = folderOfMessage(accountId, first)
  const unread = messages.some((m) => !m.seen)
  const starred = messages.every((m) => m.flagged)
  const sameAccount = messages.every((m) => m.account === first.account)
  // Who sent them (not you), for a mail rule
  const senders = ruleSenders(accountId, messages)
  // One sender (not you): to block, or unblock
  const fromSender =
    senders.length === 1 && sameAccount
      ? messages.find((m) => m.from[0]?.email.trim().toLowerCase() === senders[0])
      : undefined
  const blocked = fromSender && blockOf(accountId, fromSender)
  // Muting is for whole conversations
  const thread = conversation ?? messages
  const mutedNow = isMuted(accountId, thread)
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  // From a message's own window, replies and forwards open in windows of their own too
  const write = (fn: () => void) => run(() => (win && composeNextInWindow(), fn()))
  const away = (fn: () => Promise<void>) =>
    run(() => void fn().then(() => win && windowDropped(win, messages)))

  // Share and create: with the one message, and forwarding them all as attachments
  const createOn = !!target && (tasksOn || followUpOn)
  const shareOn = !!target && talk
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {target && (
        <>
          <MenuItem
            icon={<Reply size={18} />}
            label={t('menu.reply')}
            hint="R"
            onClick={write(() => void reply(accountId, target, 'reply'))}
          />
          <MenuItem
            icon={<ReplyAll size={18} />}
            label={t('menu.replyAll')}
            hint="A"
            onClick={write(() => void reply(accountId, target, 'all'))}
          />
          {listAddress && (
            <MenuItem
              icon={<MessagesSquare size={18} />}
              label={t('menu.replyList')}
              hint="L"
              onClick={write(() => void reply(accountId, target, 'list'))}
            />
          )}
          <MenuItem
            icon={<Forward size={18} />}
            label={t('menu.forward')}
            hint="F"
            onClick={write(() => void forward(accountId, [target]))}
          />
          <MenuSeparator />
        </>
      )}
      <MenuItem
        icon={unread ? <MailOpen size={18} /> : <Mail size={18} />}
        label={unread ? t('menu.markRead') : t('menu.markUnread')}
        hint="U"
        onClick={run(() => void setSeen(accountId, messages, unread))}
      />
      <MenuItem
        icon={<Star size={18} />}
        label={starred ? t('list.unstar') : t('list.star')}
        hint="S"
        onClick={run(() => void setStarred(accountId, messages, !starred))}
      />
      {sameAccount && (
        <MenuSub icon={<Tag size={18} />} label={t('menu.labels')} className="mail-picker">
          <LabelItems accountId={accountId} messages={messages} onClose={onClose} />
        </MenuSub>
      )}
      {folder?.role === 'snoozed' ? (
        <MenuItem
          icon={<AlarmClockOff size={18} />}
          label={t('menu.unsnooze')}
          onClick={run(() => void unsnoozeMessages(accountId, messages))}
        />
      ) : (
        <MenuSub icon={<Clock size={18} />} label={t('menu.snooze')}>
          <SnoozeItems onClose={onClose} onPick={(at) => void snoozeMessages(accountId, messages, at)} />
        </MenuSub>
      )}
      {sameAccount && (
        <MenuSub icon={<FolderInput size={18} />} label={t('menu.moveTo')} className="mail-picker">
          <FolderItems
            accountId={accountId}
            account={first.account}
            exclude={first.folder}
            onClose={onClose}
            onPick={(f) => void moveMessages(accountId, messages, f)}
          />
        </MenuSub>
      )}
      {folder?.role !== 'archive' && (
        <MenuItem
          icon={<Archive size={18} />}
          label={t('menu.archive')}
          hint="E"
          onClick={away(() => archive(accountId, messages))}
        />
      )}
      <MenuSeparator />
      <MenuSub icon={<Share2 size={18} />} label={t('menu.shareAndCreate')}>
        {target && tasksOn && (
          <MenuItem
            icon={<ListTodo size={18} />}
            label={t('menu.createTask')}
            onClick={run(() => void createTask(accountId, target))}
          />
        )}
        {target && tasksOn && (
          <MenuItem
            icon={<CalendarPlus size={18} />}
            label={t('menu.createEvent')}
            onClick={run(() => void createEvent(accountId, target))}
          />
        )}
        {target && followUpOn && (
          <MenuItem
            icon={<ListChecks size={18} />}
            label={t('menu.followUp')}
            onClick={run(() =>
              pickTime(
                t('menu.followUpTitle'),
                t('menu.followUpAdd'),
                laterChoices()[3].at,
                (at) => void followUpOnMail(accountId, target, at * 1000)
              )
            )}
          />
        )}
        {createOn && <MenuSeparator />}
        {shareOn && (
          <MenuItem
            icon={<MessagesSquare size={18} />}
            label={t('menu.shareToConversation')}
            onClick={run(() => shareToTalk(accountId, target))}
          />
        )}
        {shareOn && (
          <MenuItem
            icon={<MessagesSquare size={18} />}
            label={t('menu.discuss')}
            onClick={run(() => {
              // The whole conversation when it's the one open (or the menu's for one of its messages)
              const open = useMail.getState().accounts[accountId]?.open?.messages
              const whole =
                conversation ?? (open?.some((m) => mailKey(m) === mailKey(target)) ? open : [target])
              useMail.setState((s) => void (s.discuss = { accountId, messages: whole }))
            })}
          />
        )}
        <MenuItem
          icon={<Paperclip size={18} />}
          label={
            one ? t('menu.forwardAsAttachment') : t('menu.forwardAsAttachments', { count: messages.length })
          }
          onClick={write(() => void forward(accountId, messages, true))}
        />
      </MenuSub>
      <MenuSub icon={<ShieldAlert size={18} />} label={t('menu.junkAndBlocking')}>
        {folder?.role === 'junk' ? (
          <MenuItem
            icon={<ShieldCheck size={18} />}
            label={t('menu.notJunk')}
            onClick={away(() => setJunk(accountId, messages, false))}
          />
        ) : (
          <MenuItem
            icon={<ShieldAlert size={18} />}
            label={t('menu.reportJunk')}
            hint="!"
            onClick={away(() => setJunk(accountId, messages, true))}
          />
        )}
        {fromSender &&
          (blocked ? (
            <MenuItem
              icon={<Ban size={18} />}
              label={
                blocked.value.startsWith('@')
                  ? t('block.unblockDomain', { domain: blocked.value.slice(1) })
                  : t('block.unblock', { email: blocked.value })
              }
              onClick={run(() => void unblockSender(accountId, blocked))}
            />
          ) : (
            <>
              <MenuItem
                icon={<Ban size={18} />}
                label={t('block.address', { email: senders[0] })}
                onClick={run(() => blockSender(accountId, fromSender, false))}
              />
              <MenuItem
                icon={<Ban size={18} />}
                label={t('block.domain', { domain: domainOf(senders[0]) })}
                onClick={run(() => blockSender(accountId, fromSender, true))}
              />
            </>
          ))}
        {senders.length > 0 && (
          <MenuItem
            icon={<Filter size={18} />}
            label={senders.length === 1 ? t('menu.senderToRule') : t('list.sendersToRule')}
            onClick={run(() => sendersToRule(accountId, messages))}
          />
        )}
      </MenuSub>
      {(sameAccount || target) && (
        <MenuSub icon={<MoreHorizontal size={18} />} label={t('menu.more')}>
          {sameAccount && (
            <MenuItem
              icon={mutedNow ? <Bell size={18} /> : <BellOff size={18} />}
              label={mutedNow ? t('mute.unmute') : t('mute.mute')}
              onClick={run(() => muteConversations(accountId, thread, !mutedNow))}
            />
          )}
          {sameAccount && backend === 'imap' && (
            <MenuSub icon={<Copy size={18} />} label={t('menu.copyTo')} className="mail-picker">
              <FolderItems
                accountId={accountId}
                account={first.account}
                onClose={onClose}
                onPick={(f) => void copyMessages(accountId, messages, f)}
              />
            </MenuSub>
          )}
          {target && (
            <>
              <MenuItem
                icon={<FileText size={18} />}
                label={t('mailUx.headers.showAll')}
                onClick={run(() => void showHeaders(accountId, target))}
              />
              <MenuItem
                icon={<Code size={18} />}
                label={t('menu.viewSource')}
                onClick={run(() => void viewSource(accountId, target))}
              />
              <MenuItem
                icon={<Download size={18} />}
                label={t('menu.downloadEml')}
                onClick={run(() => void saveEml(accountId, target))}
              />
              <MenuItem
                icon={<Printer size={18} />}
                label={t('menu.print')}
                onClick={run(() => void printMessage(accountId, target))}
              />
            </>
          )}
        </MenuSub>
      )}
      <MenuSeparator />
      <MenuItem
        icon={<Trash2 size={18} />}
        danger
        label={folder?.role === 'trash' ? t('menu.deleteForGood') : t('menu.delete')}
        hint="#"
        onClick={away(() => deleteMessages(accountId, messages))}
      />
    </Menu>
  )
}
