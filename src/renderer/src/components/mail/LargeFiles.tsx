import { useState } from 'react'
import { Copy, Link2, Lock, Paperclip, ShieldAlert, X } from 'lucide-react'
import { formatBytes } from '@renderer/lib/messages'
import { showToast } from '@renderer/store/app'
import type { MailLink } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { copyText } from '@renderer/sync/actions'
import { LINK_FOLDER, uploadAsLink } from '@renderer/sync/mail-links'

// Files too large to attach well: each offered as a link (uploaded to Nextcloud, with progress), or attached
// anyway when the mail can still take it. Links already in the text are listed with their end and password.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export interface BigFile {
  id: string
  file: File
  /** Attaching is still possible (under the hard limit) */
  attachable: boolean
}

export function LargeFiles({
  accountId,
  files,
  limit,
  encrypted,
  onAttach,
  onLinked,
  onDrop
}: {
  accountId: string
  files: BigFile[]
  limit: number
  encrypted: boolean
  onAttach: (f: BigFile) => void
  onLinked: (f: BigFile, link: MailLink) => void
  onDrop: (f: BigFile) => void
}) {
  const [busy, setBusy] = useState<Record<string, { sent: number; total: number }>>({})
  const days = usePrefs((s) => s.mailLinkDays)
  const password = usePrefs((s) => s.mailLinkPassword)
  if (!files.length) return null

  const link = async (f: BigFile): Promise<void> => {
    setBusy((b) => ({ ...b, [f.id]: { sent: 0, total: f.file.size } }))
    try {
      const made = await uploadAsLink(accountId, f.file, f.id, (sent, total) =>
        setBusy((b) => ({ ...b, [f.id]: { sent, total } }))
      )
      onLinked(f, made)
    } catch (err) {
      showToast(errorText(err), 'error')
    }
    setBusy((b) => {
      const next = { ...b }
      delete next[f.id]
      return next
    })
  }

  return (
    <div className="mail-big-files">
      {files.map((f) => {
        const p = busy[f.id]
        return (
          <div key={f.id} className="mail-big-file">
            <Paperclip size={14} />
            <div className="mail-big-file-text">
              <div>
                <b>{f.file.name}</b> ({formatBytes(f.file.size)}) is larger than {formatBytes(limit)}
                {f.attachable ? ', more than many mail servers take.' : ', too large to attach.'}
              </div>
              <div className="mail-big-file-sub">
                As a link: uploaded to {LINK_FOLDER} in your files, and the text gets a link that works
                {days ? ` for ${days} days` : ' until you remove it'}
                {password ? ', with a password' : ''}.
              </div>
              {encrypted && (
                <div className="mail-big-file-sub warn">
                  <ShieldAlert size={12} /> The mail is encrypted, the linked file isn’t: anyone with the link
                  can fetch it.
                </div>
              )}
              {p && (
                <div
                  className="mail-big-progress"
                  title={`${formatBytes(p.sent)} of ${formatBytes(p.total)}`}
                >
                  <span style={{ width: `${p.total ? Math.round((p.sent / p.total) * 100) : 0}%` }} />
                </div>
              )}
            </div>
            <div className="mail-big-file-actions">
              <button className="btn btn-primary small" disabled={!!p} onClick={() => void link(f)}>
                <Link2 size={14} />{' '}
                {p
                  ? `Uploading ${p.total ? Math.round((p.sent / p.total) * 100) : 0}%`
                  : 'Send as a link instead'}
              </button>
              {f.attachable && !p && (
                <button className="btn btn-tertiary small" onClick={() => onAttach(f)}>
                  Attach anyway
                </button>
              )}
              {p ? (
                <button
                  className="icon-btn small"
                  title="Stop"
                  onClick={() => void window.hubbub.cancelUpload(f.id)}
                >
                  <X size={14} />
                </button>
              ) : (
                <button className="icon-btn small" title="Leave it out" onClick={() => onDrop(f)}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** The links in the text, with their end and password */
export function LinkChips({ links, encrypted }: { links: MailLink[]; encrypted: boolean }) {
  if (!links.length) return null
  return (
    <div className="mail-link-chips">
      {links.map((l) => (
        <span key={l.uid} className="mail-chip attachment link" title={l.url}>
          <Link2 size={13} />
          <span className="mail-chip-name">{l.name}</span>
          <span className="mail-chip-size">
            {formatBytes(l.size)}
            {l.expires
              ? ` · until ${new Date(l.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
              : ''}
          </span>
          {l.password && (
            <button
              title="Copy the link’s password, to tell the recipients another way"
              onClick={() => void copyText(l.password!, 'Password copied')}
            >
              <Lock size={12} /> <Copy size={12} />
            </button>
          )}
        </span>
      ))}
      {encrypted && (
        <span className="mail-link-warn">
          <ShieldAlert size={12} /> Linked files aren’t encrypted with the mail.
        </span>
      )}
    </div>
  )
}
