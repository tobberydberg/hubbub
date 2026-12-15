import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CloudUpload, TriangleAlert } from 'lucide-react'
import { media, type OutboxCopy } from '@shared/ipc'
import {
  chatOutboxOf,
  outboxStates,
  type ChatOutboxChange,
  type ChatOutboxData,
  type OutboxFile,
  type OutboxState
} from '@renderer/lib/chat-outbox'
import type { PendingChange } from '@renderer/lib/offline-queue'
import { formatBytes } from '@renderer/lib/messages'
import { uploadWaiting } from '@renderer/sync/attachments'
import { editWaiting, loadThumb, removeWaiting, thumbOf, useChatOutbox } from '@renderer/sync/chat-outbox'
import { retryChange, serverReachable, useOffline } from '@renderer/sync/offline'
import { Avatar } from '../common/Avatar'
import { FileTypeIcon } from './Attachments'
import { MessageText } from './MessageText'

// A chat message waiting in the outbox (see sync/chat-outbox.ts), shown where it will be in the
// conversation, like one being sent: waiting for the connection, or held with the server's reason.
// It can be put back in the message box to change it, or removed, until it's being sent.

export interface OutboxEntry {
  change: ChatOutboxChange
  state: OutboxState
}

const NONE: PendingChange[] = []

/** The conversation shows those not in a thread (a thread's own show in its panel) */
export const notInThread = (d: ChatOutboxData): boolean => !d.threadId

/** A conversation's messages waiting, with how each stands; `keep` picks those a view shows */
export function useOutboxEntries(
  accountId: string,
  token: string,
  keep: (d: ChatOutboxData) => boolean
): OutboxEntry[] {
  const queue = useOffline((s) => s.queues[accountId] ?? NONE)
  const sending = useChatOutbox((s) => s.sending[accountId])
  return useMemo(
    () => outboxStates(chatOutboxOf(queue, token), sending).filter((e) => keep(e.change.data)),
    [queue, token, sending, keep]
  )
}

/** A picture waiting to be sent: from the file while Hubbub runs, or from the copy kept of it */
export function useWaitingThumb(
  accountId: string,
  f: { id: string; copy?: OutboxCopy; mime?: string; size?: number; preview?: string; fileId?: string }
): string | undefined {
  const [thumb, setThumb] = useState(() => thumbOf(f.id))
  const needed = !f.preview && !thumb && !!f.copy
  useEffect(() => {
    if (!needed) return
    let live = true
    void loadThumb(accountId, f).then((url) => {
      if (live && url) setThumb(url)
    })
    return () => {
      live = false
    }
    // The file's id names it (and its copy) for good
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, f.id, needed])
  return f.preview ?? thumb ?? (f.fileId ? media.preview(accountId, f.fileId, 128) : undefined)
}

function WaitingFile({ accountId, file }: { accountId: string; file: OutboxFile }) {
  const { t } = useTranslation('chat')
  const src = useWaitingThumb(accountId, file)
  return (
    <div className={`composer-file${src ? ' image' : ''}${file.sent ? ' sent' : ''}`} title={file.name}>
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="composer-file-icon">
          <FileTypeIcon mime={file.mime} />
        </span>
      )}
      <span className="composer-file-text">
        <span className="composer-file-name">{file.name}</span>
        <span className="composer-file-size">
          {file.sent ? t('outbox.fileSent') : formatBytes(file.size)}
        </span>
      </span>
    </div>
  )
}

export function OutboxPost({
  accountId,
  entry,
  selfId,
  selfName
}: {
  accountId: string
  entry: OutboxEntry
  selfId?: string
  selfName?: string
}) {
  const { t } = useTranslation(['chat', 'common'])
  const { change, state } = entry
  const d = change.data
  const [busy, setBusy] = useState(false)
  const held = state === 'held'
  const run = (fn: () => Promise<unknown>) => (): void => {
    setBusy(true)
    void fn().finally(() => setBusy(false))
  }
  const status =
    state === 'sending'
      ? t('common:status.sending')
      : held
        ? t('outbox.held')
        : state === 'behind'
          ? t('outbox.behind')
          : t('outbox.waiting')
  return (
    <div className={`post own pending outbox outbox-${state}${held ? ' failed' : ''}`}>
      <div className="post-gutter">
        <Avatar accountId={accountId} userId={selfId} name={selfName ?? t('messageList.me')} size={32} />
      </div>
      <div className="post-content">
        <div className="post-header">
          <span className="post-name">{selfName}</span>
          <span className="post-time outbox-status" title={held ? undefined : t('outbox.waitingTitle')}>
            {held ? <TriangleAlert size={12} /> : <CloudUpload size={12} />}
            {status}
          </span>
        </div>
        {d.text && <MessageText markdown={d.text} />}
        {d.files.length > 0 && (
          <div className="outbox-files">
            {d.files.map((f) => (
              <WaitingFile key={f.id} accountId={accountId} file={f} />
            ))}
          </div>
        )}
        {state !== 'sending' && (
          <div className="pending-actions">
            {held && (
              <button disabled={busy} onClick={run(() => retryChange(accountId, change.id))}>
                {t('common:actions.tryAgain')}
              </button>
            )}
            <button
              disabled={busy}
              onClick={run(async () => {
                if ((await editWaiting(accountId, change.id)) && serverReachable(accountId))
                  uploadWaiting(accountId)
              })}
            >
              {t('common:actions.edit')}
            </button>
            <button disabled={busy} onClick={run(() => removeWaiting(accountId, change.id))}>
              {t('common:actions.remove')}
            </button>
            {held && change.error && <span className="outbox-reason">{change.error}</span>}
          </div>
        )}
      </div>
    </div>
  )
}
