import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CalendarPlus,
  ChevronRight,
  FolderDown,
  MapPin,
  Paperclip,
  Repeat,
  UserPlus,
  Users
} from 'lucide-react'
import { FolderIcon } from '../common/FolderIcon'
import type { MailFilePreview } from '@shared/ipc'
import type { MailAddress } from '@shared/mail'
import { formatBytes } from '@renderer/lib/messages'
import { mailItems } from '@renderer/lib/preview'
import { previewKind, READ_LIMIT } from '@renderer/lib/preview-kind'
import { icsEvents, vcardContacts } from '@renderer/lib/preview-cards'
import { extractPlan, listZip, zipTree, type ZipNode } from '@renderer/lib/zip-entries'
import { dateLocale } from '@renderer/lib/locale'
import { setApp, showToast } from '@renderer/store/app'
import { accountOf, addToCalendar, addToContacts, extractZip } from '@renderer/sync/preview'
import { reloadFiles } from '@renderer/sync/file-browser'
import { MailFrame } from '../mail/MailFrame'
import { Avatar } from '../common/Avatar'
import { Badge, FileCard, NotShown, Spinner, decodeText, useBytes, type ViewProps } from './parts'

// Mail files, zip files, invitations and contact cards in the file viewer: a mail file as Mail shows a
// message (its text in Mail's frame, where nothing runs), a zip's contents with "Extract to this folder"
// in Files, and what an .ics or .vcf holds with "Add to calendar" or "Add to contacts".

const fullDate = (ms: number, time = true): string =>
  new Date(ms).toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(time ? { hour: '2-digit', minute: '2-digit' } : {})
  })

const clock = (ms: number): string =>
  new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })

const who = (list: MailAddress[]): string =>
  list.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ')

export function EmlView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.eml)
  const [mail, setMail] = useState<MailFilePreview | Error | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { register } = props
  useEffect(() => register({ scroller: () => scroller.current }), [register])
  useEffect(() => {
    if (bytes.state !== 'ready') return
    let current = true
    setMail(null)
    window.hubbub.preview.mail(bytes.data).then(
      (m) => current && setMail(m),
      (err: unknown) => current && setMail(err instanceof Error ? err : new Error(String(err)))
    )
    return () => {
      current = false
    }
  }, [bytes])
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (!mail) return <Spinner />
  if (mail instanceof Error) return <NotShown {...props} bytes={{ state: 'error', error: mail.message }} />
  const attachments = mail.body.attachments.filter((a) => !a.inline)
  const open = (id: string): void => {
    const items = mailItems(accountOf(props.item), { key: mail.body.key, attachments: mail.body.attachments })
    setApp({
      modal: {
        type: 'preview',
        items,
        index: Math.max(
          0,
          items.findIndex((i) => i.key.endsWith(`:${id}`))
        )
      }
    })
  }
  return (
    <div className="fv-doc fv-paper-scroll" ref={scroller} tabIndex={-1}>
      <div className="fv-paper fv-mail">
        <h2 className="fv-mail-subject">{mail.subject || t('preview.noSubject')}</h2>
        <div className="fv-mail-head">
          {mail.from[0] && (
            <Avatar
              accountId={accountOf(props.item) ?? ''}
              name={mail.from[0].name || mail.from[0].email}
              size={36}
            />
          )}
          <div className="fv-mail-who">
            <div>
              <b>{mail.from[0]?.name || mail.from[0]?.email}</b>
              {mail.from[0]?.name && <span className="fv-dim"> &lt;{mail.from[0].email}&gt;</span>}
            </div>
            {mail.to.length > 0 && (
              <div className="fv-dim">
                {t('preview.mailTo')} {who(mail.to)}
              </div>
            )}
            {mail.cc.length > 0 && (
              <div className="fv-dim">
                {t('preview.mailCc')} {who(mail.cc)}
              </div>
            )}
          </div>
          {mail.date && <div className="fv-dim fv-mail-date">{fullDate(mail.date)}</div>}
        </div>
        <MailFrame html={mail.body.html} plain={mail.body.plain} />
        {attachments.length > 0 && (
          <div className="fv-mail-files">
            {attachments.map((a) => (
              <button
                key={a.id}
                className="fv-mail-file"
                onClick={() => open(a.id)}
                title={t('preview.show', { name: a.name })}
              >
                <Paperclip size={14} />
                <span>{a.name}</span>
                <span className="fv-dim">{formatBytes(a.size)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function ZipView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.zip)
  const listing = useMemo(() => {
    if (bytes.state !== 'ready') return null
    try {
      return listZip(bytes.data)
    } catch (err) {
      return err instanceof Error ? err : new Error(String(err))
    }
  }, [bytes])
  const tree = useMemo(() => (Array.isArray(listing) ? zipTree(listing) : []), [listing])
  const [busy, setBusy] = useState<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { register } = props
  useEffect(() => register({ scroller: () => scroller.current }), [register])
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (!Array.isArray(listing))
    return <NotShown {...props} bytes={{ state: 'error', error: listing?.message ?? t('preview.notAZip') }} />
  const s = props.item.source
  // Into the folder it's in, from Files only
  const into =
    s.kind === 'files' &&
    props.folder !== undefined &&
    s.path?.startsWith(`${props.folder.replace(/\/+$/, '')}/`)
      ? props.folder
      : null
  const plan = extractPlan(listing)
  const files = tree.reduce((n, c) => n + (c.folder ? c.files : c.unsafe ? 0 : 1), 0)
  const size = tree.reduce((n, c) => n + (c.unsafe ? 0 : c.size), 0)
  const extract = async (): Promise<void> => {
    if (!into || s.kind !== 'files' || bytes.state !== 'ready') return
    setBusy(0)
    const done = await extractZip(s.accountId, into, bytes.data, plan, setBusy)
    setBusy(null)
    showToast(t('preview.extracted', { count: done }))
    void reloadFiles(s.accountId)
  }
  return (
    <div className="fv-doc fv-paper-scroll" ref={scroller} tabIndex={-1}>
      <div className="fv-paper fv-zip">
        <div className="fv-zip-head">
          <span>{t('preview.zipSummary', { count: files, size: formatBytes(size) || '0 B' })}</span>
          {into && (
            <button
              className="btn btn-primary"
              disabled={busy !== null || !!plan.refused || !plan.files.length}
              onClick={() => void extract()}
              title={
                plan.refused === 'tooMany'
                  ? t('preview.extractTooMany', { count: plan.files.length })
                  : plan.refused === 'tooLarge'
                    ? t('preview.extractTooLarge')
                    : undefined
              }
            >
              <FolderDown size={16} />{' '}
              {busy !== null
                ? t('preview.extracting', { done: busy, count: plan.files.length })
                : t('preview.extract')}
            </button>
          )}
        </div>
        {plan.refused && (
          <div className="fv-note">
            {plan.refused === 'tooMany'
              ? t('preview.extractTooMany', { count: listing.length })
              : t('preview.extractTooLarge')}
          </div>
        )}
        {plan.unsafe.length > 0 && (
          <div className="fv-note">{t('preview.zipUnsafe', { count: plan.unsafe.length })}</div>
        )}
        <div className="fv-zip-list" role="tree">
          {tree.map((n) => (
            <ZipRow key={n.path} node={n} depth={0} />
          ))}
        </div>
      </div>
    </div>
  )
}

function ZipRow({ node, depth }: { node: ZipNode; depth: number }) {
  const { t } = useTranslation('files')
  const [open, setOpen] = useState(false)
  return (
    <>
      <div
        className={`fv-zip-row${node.unsafe ? ' unsafe' : ''}`}
        role="treeitem"
        aria-expanded={node.folder ? open : undefined}
        style={{ paddingLeft: 10 + depth * 18 }}
        onClick={() => node.folder && setOpen(!open)}
        title={node.unsafe ? t('preview.zipUnsafeOne') : node.path}
      >
        {node.folder ? (
          <>
            <ChevronRight size={14} className={`fv-zip-caret${open ? ' open' : ''}`} />
            <FolderIcon size={16} />
          </>
        ) : (
          <>
            <span className="fv-zip-caret" />
            <Badge name={node.name} kind={previewKind(node.name)} />
          </>
        )}
        <span className="fv-zip-name">{node.folder ? `${node.name}/` : node.name}</span>
        <span className="fv-dim">
          {node.folder
            ? t('preview.zipFolder', { count: node.files, size: formatBytes(node.size) || '0 B' })
            : formatBytes(node.size)}
        </span>
      </div>
      {open && node.children.map((c) => <ZipRow key={c.path} node={c} depth={depth + 1} />)}
    </>
  )
}

export function IcsView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.ics)
  const text = useMemo(() => (bytes.state === 'ready' ? decodeText(bytes.data) : null), [bytes])
  const parsed = useMemo(() => {
    if (text === null) return null
    try {
      return icsEvents(text)
    } catch (err) {
      return err instanceof Error ? err : new Error(String(err))
    }
  }, [text])
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (!parsed || parsed instanceof Error || !parsed.events.length)
    return <FileCard item={props.item} kind={props.kind} note={t('preview.noEvents')} />
  const accountId = accountOf(props.item)
  const shown = parsed.events.slice(0, 20)
  return (
    <div className="fv-center">
      <div className="fv-card wide">
        <Badge name={props.item.name} kind={props.kind} big />
        {shown.map((e, i) => (
          <div key={i} className="fv-event">
            <div className="fv-card-name">{e.title || t('preview.untitled')}</div>
            <div className="fv-card-meta">
              {e.start ? fullDate(e.start, !e.allDay) : ''}
              {e.end && !e.allDay ? `–${clock(e.end)}` : ''}
              {e.repeats && (
                <span title={t('preview.repeats')}>
                  {' '}
                  <Repeat size={12} />
                </span>
              )}
            </div>
            {e.location && (
              <div className="fv-card-meta">
                <MapPin size={12} /> {e.location}
              </div>
            )}
            {(e.attendees > 0 || e.organizer) && (
              <div className="fv-card-meta">
                <Users size={12} />{' '}
                {[
                  e.organizer && t('preview.organizer', { name: e.organizer }),
                  e.attendees > 0 && t('preview.invited', { count: e.attendees })
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        ))}
        {parsed.events.length > shown.length && (
          <div className="fv-card-note">
            {t('preview.moreEvents', { count: parsed.events.length - shown.length })}
          </div>
        )}
        <div className="fv-card-actions">
          {accountId && text && (
            <button
              className="btn btn-primary"
              onClick={() => addToCalendar(accountId, props.item.name, text)}
            >
              <CalendarPlus size={16} /> {t('preview.addToCalendar')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function VcfView(props: ViewProps) {
  const { t } = useTranslation('files')
  const bytes = useBytes(props.item, READ_LIMIT.vcf)
  const contacts = useMemo(
    () => (bytes.state === 'ready' ? vcardContacts(decodeText(bytes.data)) : null),
    [bytes]
  )
  if (bytes.state !== 'ready')
    return bytes.state === 'loading' ? <Spinner /> : <NotShown {...props} bytes={bytes} />
  if (!contacts?.length)
    return <FileCard item={props.item} kind={props.kind} note={t('preview.noContacts')} />
  const accountId = accountOf(props.item)
  const shown = contacts.slice(0, 20)
  return (
    <div className="fv-center">
      <div className="fv-card wide">
        {shown.map((c) => (
          <div key={c.uid} className="fv-contact">
            {c.photo ? (
              <img className="fv-contact-photo" src={c.photo} alt="" />
            ) : (
              <Avatar accountId={accountOf(props.item) ?? ''} name={c.name} size={44} />
            )}
            <div>
              <div className="fv-card-name">{c.name}</div>
              {(c.title || c.organization) && (
                <div className="fv-card-meta">{[c.title, c.organization].filter(Boolean).join(', ')}</div>
              )}
              {c.emails.map((e) => (
                <div key={e.value} className="fv-card-meta">
                  {e.value}
                </div>
              ))}
              {c.phones.map((p) => (
                <div key={p.value} className="fv-card-meta">
                  {p.value}
                </div>
              ))}
            </div>
          </div>
        ))}
        {contacts.length > shown.length && (
          <div className="fv-card-note">
            {t('preview.moreContacts', { count: contacts.length - shown.length })}
          </div>
        )}
        <div className="fv-card-actions">
          {accountId && (
            <button className="btn btn-primary" onClick={() => void addToContacts(accountId, contacts)}>
              <UserPlus size={16} /> {t('preview.addToContacts', { count: contacts.length })}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
