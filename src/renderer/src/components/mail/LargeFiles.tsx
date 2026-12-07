import { useState } from 'react'
import { Copy, Link2, Lock, Paperclip, ShieldAlert, X } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { formatBytes } from '@renderer/lib/messages'
import { showToast, useApp } from '@renderer/store/app'
import type { MailLink } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { copyText } from '@renderer/sync/actions'
import { LINK_FOLDER, uploadAsLink } from '@renderer/sync/mail-links'
import { dateLocale } from '@renderer/lib/locale'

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
  const { t } = useTranslation('mail')
  const [busy, setBusy] = useState<Record<string, { sent: number; total: number }>>({})
  const days = usePrefs((s) => s.mailLinkDays)
  const password = usePrefs((s) => s.mailLinkPassword)
  // A link is made in the text before it's sent, so it needs Nextcloud now (also for the Outbox)
  const reachable = useApp((s) => s.networkOnline && s.accounts[accountId]?.status === 'online')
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
                <Trans
                  t={t}
                  i18nKey={f.attachable ? 'largeFiles.largerThanServers' : 'largeFiles.tooLarge'}
                  values={{ name: f.file.name, size: formatBytes(f.file.size), limit: formatBytes(limit) }}
                  components={{ b: <b /> }}
                />
              </div>
              <div className="mail-big-file-sub">
                {days
                  ? t(password ? 'largeFiles.asLinkDaysPassword' : 'largeFiles.asLinkDays', {
                      folder: LINK_FOLDER,
                      count: days
                    })
                  : t(password ? 'largeFiles.asLinkForeverPassword' : 'largeFiles.asLinkForever', {
                      folder: LINK_FOLDER
                    })}
              </div>
              {!reachable && !p && (
                <div className="mail-big-file-sub warn">
                  <ShieldAlert size={12} />{' '}
                  {t(f.attachable ? 'largeFiles.unreachableAttach' : 'largeFiles.unreachableLeaveOut')}
                </div>
              )}
              {encrypted && (
                <div className="mail-big-file-sub warn">
                  <ShieldAlert size={12} /> {t('largeFiles.encryptedWarning')}
                </div>
              )}
              {p && (
                <div
                  className="mail-big-progress"
                  title={t('largeFiles.progress', { sent: formatBytes(p.sent), total: formatBytes(p.total) })}
                >
                  <span style={{ width: `${p.total ? Math.round((p.sent / p.total) * 100) : 0}%` }} />
                </div>
              )}
            </div>
            <div className="mail-big-file-actions">
              <button
                className="btn btn-primary small"
                disabled={!!p || !reachable}
                onClick={() => void link(f)}
              >
                <Link2 size={14} />{' '}
                {p
                  ? t('largeFiles.uploading', { percent: p.total ? Math.round((p.sent / p.total) * 100) : 0 })
                  : t('largeFiles.sendAsLink')}
              </button>
              {f.attachable && !p && (
                <button className="btn btn-tertiary small" onClick={() => onAttach(f)}>
                  {t('largeFiles.attachAnyway')}
                </button>
              )}
              {p ? (
                <button
                  className="icon-btn small"
                  title={t('largeFiles.stop')}
                  onClick={() => void window.hubbub.cancelUpload(f.id)}
                >
                  <X size={14} />
                </button>
              ) : (
                <button className="icon-btn small" title={t('largeFiles.leaveOut')} onClick={() => onDrop(f)}>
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
  const { t } = useTranslation('mail')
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
              ? ` · ${t('largeFiles.until', { date: new Date(l.expires).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) })}`
              : ''}
          </span>
          {l.password && (
            <button
              title={t('largeFiles.copyPassword')}
              onClick={() => void copyText(l.password!, t('largeFiles.passwordCopied'))}
            >
              <Lock size={12} /> <Copy size={12} />
            </button>
          )}
        </span>
      ))}
      {encrypted && (
        <span className="mail-link-warn">
          <ShieldAlert size={12} /> {t('largeFiles.linksNotEncrypted')}
        </span>
      )}
    </div>
  )
}
