import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, RefreshCw, Sparkles } from 'lucide-react'
import { toPlainText, belongsTo } from '@renderer/lib/messages'
import { t } from '@renderer/i18n'
import { chatKey, useApp } from '@renderer/store/app'
import { copyText } from '@renderer/sync/actions'
import { stageText } from '@renderer/lib/ai-tasks'
import { aiErrorText, summarizeChat, summarizeText, type TaskUpdate } from '@renderer/sync/ai'
import { MessageText } from '../channel/MessageText'

// A summary by the server's AI, in the side panel: of what you missed in a conversation (Talk's own
// "summarize unread messages"), or of a thread.

export function SummaryPanel({
  accountId,
  token,
  fromMessageId,
  rootId
}: {
  accountId: string
  token: string
  fromMessageId?: number
  rootId?: number
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [summary, setSummary] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [parts, setParts] = useState(0)
  const [update, setUpdate] = useState<TaskUpdate | null>(null)
  const [run, setRun] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    setSummary(null)
    setError(null)
    setParts(0)
    setUpdate(null)
    const onUpdate = (u: TaskUpdate): void => {
      if (!abort.signal.aborted) setUpdate(u)
    }
    const work = rootId
      ? summarizeText(accountId, threadText(accountId, token, rootId), abort.signal, onUpdate)
      : summarizeChat(accountId, token, fromMessageId ?? 0, abort.signal, setParts, onUpdate)
    work
      .then((s) => !abort.signal.aborted && setSummary(s))
      .catch((err: unknown) => {
        if (!abort.signal.aborted) setError(aiErrorText(err))
      })
    return () => abort.abort()
  }, [accountId, token, fromMessageId, rootId, run])

  return (
    <div className="rhs-body summary-panel">
      {summary ? (
        <>
          <div className="summary-note">
            <Sparkles size={14} /> {t('summary.note')}
          </div>
          <MessageText markdown={summary} className="summary-text" />
          <div className="summary-actions">
            <button
              className="btn btn-tertiary small"
              onClick={() => void copyText(summary, t('summary.copied'))}
            >
              <Copy size={14} /> {t('common:actions.copy')}
            </button>
            <button className="btn btn-tertiary small" onClick={() => setRun((r) => r + 1)}>
              <RefreshCw size={14} /> {t('summary.again')}
            </button>
          </div>
        </>
      ) : error ? (
        <div className="empty-state">
          <p>{error}</p>
          <button className="btn btn-tertiary" onClick={() => setRun((r) => r + 1)}>
            {t('common:actions.tryAgain')}
          </button>
        </div>
      ) : update?.partial ? (
        <>
          <div className="summary-note">
            <Sparkles size={14} />{' '}
            {parts ? t('summary.writingPart', { part: parts + 1 }) : t('summary.writing')}
          </div>
          <MessageText markdown={update.partial} className="summary-text" />
        </>
      ) : (
        <div className="empty-state">
          <div className="spinner" />
          <p>{parts ? t('summary.summarizingPart', { part: parts + 1 }) : t('summary.summarizing')}</p>
          {update && <p className="summary-stage">{stageText(update.stage)}</p>}
        </div>
      )}
    </div>
  )
}

/** A thread as text for the summary: "Name: message" per message, oldest first */
function threadText(accountId: string, token: string, rootId: number): string {
  const chat = useApp.getState().chats[chatKey(accountId, token)]
  if (!chat) return ''
  const root = chat.byId[rootId]
  const replies = chat.ids.map((id) => chat.byId[id]).filter((m) => m && belongsTo(m, rootId, chat.byId))
  return [root, ...replies]
    .filter((m) => m && !m.systemMessage)
    .map((m) => `${m.actorDisplayName || t('chat:guest')}: ${toPlainText(m)}`)
    .join('\n\n')
}
