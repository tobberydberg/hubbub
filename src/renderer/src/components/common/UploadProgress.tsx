import { CheckCircle2, X } from 'lucide-react'
import { formatBytes } from '@renderer/lib/messages'
import { cancelUpload, useUploads, type Upload } from '@renderer/store/uploads'
import { FileTypeIcon } from '../channel/Attachments'

// Files on their way up, with how far each is and a way to stop it: above a conversation's message box,
// and in Files.

export function UploadProgressList({
  accountId,
  match,
  className
}: {
  accountId: string
  /** Which uploads to show */
  match: (u: Upload) => boolean
  className?: string
}) {
  const uploads = useUploads((s) => s.items)
  const list = Object.values(uploads).filter((u) => u.accountId === accountId && match(u))
  if (!list.length) return null
  return (
    <div className={`upload-list ${className ?? ''}`} role="status">
      {list.map((u) => {
        const fraction = u.total ? Math.min(1, u.sent / u.total) : 0
        return (
          <div key={u.id} className={`upload-row ${u.state}`}>
            <span className="upload-icon">
              {u.state === 'done' ? <CheckCircle2 size={18} /> : <FileTypeIcon mime={undefined} />}
            </span>
            <span className="upload-text">
              <span className="upload-name">{u.name}</span>
              <span className="upload-bar">
                <span style={{ width: `${fraction * 100}%` }} />
              </span>
              <span className="upload-status">
                {u.state === 'done'
                  ? 'Uploaded'
                  : u.sent
                    ? `${formatBytes(u.sent)} of ${formatBytes(u.total)} · ${Math.floor(fraction * 100)}%`
                    : `Starting… ${formatBytes(u.total)}`}
              </span>
            </span>
            {u.state === 'progress' && (
              <button
                className="icon-btn small"
                title="Cancel the upload"
                onClick={() => void cancelUpload(u.id)}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
