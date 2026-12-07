import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, FolderOpen, RotateCw, Trash2, X } from 'lucide-react'
import type { DownloadItem } from '@shared/ipc'
import { formatBytes } from '@renderer/lib/messages'
import { showToast } from '@renderer/store/app'
import { useDownloads } from '@renderer/store/downloads'
import { downloadToComputer } from '@renderer/sync/files'
import { anchorFrom, Popover, type Anchor } from './common/Menu'
import { dateLocale } from '@renderer/lib/locale'

// Downloads, top right as in Mattermost: a button (with how far the downloads under way are) that shows
// the recent downloads, to follow, cancel, open, show in their folder or download again.

const isMac = window.hubbub.platform === 'darwin'

/** Under way: how far, 0..1, or null when the size isn't known */
const fraction = (d: DownloadItem): number | null => (d.size ? Math.min(1, d.received / d.size) : null)

export function DownloadsButton() {
  const { t } = useTranslation()
  const items = useDownloads((s) => s.items)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const [seen, setSeen] = useState(0)
  const active = items.filter((d) => d.state === 'progress')
  const size = active.reduce((n, d) => n + (d.size ?? 0), 0)
  const progress = active.length && size ? active.reduce((n, d) => n + d.received, 0) / size : null
  // Finished since the list was last looked at
  const fresh = items.filter((d) => d.state === 'done' && (d.finishedAt ?? 0) > seen).length

  // The newest started download opens the list, as in Mattermost
  const newest = items[0]?.state === 'progress' ? items[0].id : null
  const [opened, setOpened] = useState<string | null>(null)
  useEffect(() => {
    if (!newest || newest === opened) return
    setOpened(newest)
    const btn = document.querySelector<HTMLElement>('.dl-btn')
    if (btn) setAnchor(anchorFrom(btn, 'right'))
  }, [newest, opened])

  if (!items.length) return null
  return (
    <>
      <button
        className={`gh-icon-btn dl-btn${anchor ? ' active' : ''}${active.length ? ' busy' : ''}`}
        title={
          active.length === 1
            ? t('downloads.downloadingOne', { name: active[0].name })
            : active.length
              ? t('downloads.downloadingFiles', { count: active.length })
              : t('downloads.title')
        }
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          setSeen(Date.now())
          setAnchor(anchor ? null : anchorFrom(e.currentTarget, 'right'))
        }}
      >
        {active.length > 0 && <Ring progress={progress} />}
        <Download size={16} />
        {!active.length && fresh > 0 && !anchor && <span className="dl-dot" />}
      </button>
      {anchor && (
        <Popover
          anchor={anchor}
          onClose={() => {
            setSeen(Date.now())
            setAnchor(null)
          }}
          className="popover notif-panel dl-panel"
        >
          <div className="notif-head">
            <h3>{t('downloads.title')}</h3>
            {items.some((d) => d.state !== 'progress') && (
              <button
                className="notif-clear"
                title={t('downloads.clearListTitle')}
                onClick={() => void window.hubbub.downloads.forget()}
              >
                <Trash2 size={14} /> {t('downloads.clearList')}
              </button>
            )}
          </div>
          <div className="notif-list">
            {items.map((d) => (
              <DownloadRow key={d.id} d={d} />
            ))}
          </div>
          <button className="dl-folder" onClick={() => void window.hubbub.downloads.openFolder()}>
            <FolderOpen size={15} /> {t('downloads.openFolder')}
          </button>
        </Popover>
      )}
    </>
  )
}

/** A ring around the button, filling as the downloads go */
function Ring({ progress }: { progress: number | null }) {
  const r = 13
  const c = 2 * Math.PI * r
  return (
    <svg className={`dl-ring${progress === null ? ' spin' : ''}`} viewBox="0 0 30 30" aria-hidden>
      <circle cx="15" cy="15" r={r} className="dl-ring-track" />
      <circle
        cx="15"
        cy="15"
        r={r}
        className="dl-ring-fill"
        strokeDasharray={c}
        strokeDashoffset={progress === null ? c * 0.7 : c * (1 - progress)}
      />
    </svg>
  )
}

const when = (ms: number | undefined): string => {
  if (!ms) return ''
  const d = new Date(ms)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
}

function DownloadRow({ d }: { d: DownloadItem }) {
  const { t } = useTranslation()
  const f = fraction(d)
  const openable = d.state === 'done' && !d.missing
  const status =
    d.state === 'progress'
      ? d.size
        ? t('downloads.progress', { received: formatBytes(d.received), size: formatBytes(d.size) })
        : `${formatBytes(d.received)}…`
      : d.state === 'done'
        ? d.missing
          ? t('downloads.missing')
          : `${formatBytes(d.size ?? d.received)} · ${when(d.finishedAt)}`
        : d.state === 'cancelled'
          ? t('downloads.cancelled')
          : d.error
            ? t('downloads.failedWith', { error: d.error })
            : t('downloads.failed')
  return (
    <div className={`dl-row ${d.state}${d.missing ? ' missing' : ''}`}>
      <button
        className="dl-main"
        disabled={!openable}
        title={openable ? t('downloads.open', { name: d.name }) : undefined}
        onClick={() =>
          void window.hubbub.downloads.open(d.id).catch((err: unknown) =>
            showToast(
              t('downloads.openFailed', {
                name: d.name,
                error: err instanceof Error ? err.message : String(err)
              }),
              'error'
            )
          )
        }
      >
        <span className="dl-name">{d.name}</span>
        {d.state === 'progress' && (
          <span className="dl-bar">
            <span
              className={f === null ? 'unknown' : ''}
              style={f === null ? undefined : { width: `${f * 100}%` }}
            />
          </span>
        )}
        <span className="dl-status">{status}</span>
      </button>
      {d.state === 'progress' && (
        <button
          className="icon-btn small"
          title={t('actions.cancel')}
          onClick={() => void window.hubbub.downloads.cancel(d.id)}
        >
          <X size={15} />
        </button>
      )}
      {openable && (
        <button
          className="icon-btn small"
          title={isMac ? t('downloads.showInFinder') : t('downloads.showInFolder')}
          onClick={() => void window.hubbub.downloads.show(d.id)}
        >
          <FolderOpen size={15} />
        </button>
      )}
      {/* Mail attachments have no place in your files to download again from */}
      {(d.state === 'failed' || d.state === 'cancelled' || d.missing) && !!d.remotePath && (
        <button
          className="icon-btn small"
          title={t('downloads.downloadAgain')}
          onClick={() => void downloadToComputer(d.accountId, d.remotePath, d.name)}
        >
          <RotateCw size={15} />
        </button>
      )}
      {d.state !== 'progress' && (
        <button
          className="icon-btn small"
          title={t('downloads.forget')}
          onClick={() => void window.hubbub.downloads.forget([d.id])}
        >
          <X size={15} />
        </button>
      )}
    </div>
  )
}
