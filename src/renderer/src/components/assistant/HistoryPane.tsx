import { RefreshCw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AiTask } from '@renderer/api/talk'
import type { TaskType } from '@renderer/lib/ai-tasks'
import { useAssistant } from '@renderer/store/assistant'
import { deleteHistoryTask, loadHistory, openHistoryTask } from '@renderer/sync/assistant'
import { dateLocale } from '@renderer/lib/locale'

// Earlier tool results, as your Nextcloud server keeps them (it clears old ones after a while).

// The server's statuses, by the keys of their words (a finished one says nothing)
const STATUS: Record<string, 'waiting' | 'working' | 'failed' | 'cancelled' | undefined> = {
  STATUS_SCHEDULED: 'waiting',
  STATUS_RUNNING: 'working',
  STATUS_FAILED: 'failed',
  STATUS_CANCELLED: 'cancelled'
}

/** The task's own text input (not an option such as the model), short, to recognise a run by */
function preview(task: AiTask, type: TaskType | undefined): string {
  const input = task.input ?? {}
  const keys = type
    ? Object.entries(type.inputShape)
        .filter(([, s]) => s.type === 'Text')
        .map(([k]) => k)
    : ['input']
  const text = keys
    .map((k) => input[k])
    .find((v): v is string => typeof v === 'string' && v.trim().length > 0)
  return text ? text.replace(/\s+/g, ' ').slice(0, 160) : ''
}

export function HistoryPane({ accountId }: { accountId: string }) {
  const { t } = useTranslation('assistant')
  const history = useAssistant((s) => s.accounts[accountId]?.history)
  const error = useAssistant((s) => s.accounts[accountId]?.historyError)
  const types = useAssistant((s) => s.accounts[accountId]?.types)

  return (
    <main className="center ai-pane">
      <div className="channel-header">
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{t('history.title')}</span>
          </div>
          <div className="ch-meta">{t('history.sub')}</div>
        </div>
        <button className="icon-btn" title={t('history.refresh')} onClick={() => void loadHistory(accountId)}>
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="ai-tool-scroll">
        <div className="ai-tool">
          {error && <p className="ai-error">{error}</p>}
          {history === undefined || history === null ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !history.length ? (
            <div className="empty-state">
              <p>{t('history.empty')}</p>
            </div>
          ) : (
            <ul className="ai-history">
              {history.map((task) => (
                <li key={task.id}>
                  <button className="ai-history-item" onClick={() => openHistoryTask(accountId, task)}>
                    <span className="ai-history-top">
                      <strong>{types?.[task.type]?.name ?? task.type}</strong>
                      {STATUS[task.status] && (
                        <span className="ai-history-status">
                          {t(`history.status.${STATUS[task.status]!}`)}
                        </span>
                      )}
                      <span className="ai-history-when">
                        {task.lastUpdated
                          ? new Date(task.lastUpdated * 1000).toLocaleString(dateLocale(), {
                              dateStyle: 'medium',
                              timeStyle: 'short'
                            })
                          : ''}
                      </span>
                    </span>
                    {preview(task, types?.[task.type]) && (
                      <span className="ai-history-input">{preview(task, types?.[task.type])}</span>
                    )}
                  </button>
                  <button
                    className="icon-btn small"
                    title={t('history.remove')}
                    onClick={() => void deleteHistoryTask(accountId, task.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </main>
  )
}
