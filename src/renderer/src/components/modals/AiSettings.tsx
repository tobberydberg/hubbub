import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { sharedOptions, toolTypes, type SharedOption, type TaskType } from '@renderer/lib/ai-tasks'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { aiTaskTypes, assistantVersion } from '@renderer/sync/ai'
import { showAssistant } from '@renderer/sync/assistant'

// Settings → AI: per server, what its AI can do and the choices it leaves to you (with the OpenAI
// integration: the model and the answer length), used for everything Hubbub asks it.

export function AiSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const ids = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const online = ids.filter((id) => accounts[id]?.status === 'online')
  if (!online.length) return <p className="help">{t('ai.connect')}</p>
  return (
    <>
      {online.map((id) => (
        <ServerAi
          key={id}
          accountId={id}
          label={online.length > 1 ? accounts[id]!.info.label : undefined}
          onClose={onClose}
        />
      ))}
    </>
  )
}

function ServerAi({ accountId, label, onClose }: { accountId: string; label?: string; onClose: () => void }) {
  const { t } = useTranslation(['settings', 'common'])
  const [types, setTypes] = useState<Record<string, TaskType> | null>(null)
  const [assistant, setAssistant] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const options = usePrefs((s) => s.aiOptions[accountId])

  useEffect(() => {
    let current = true
    const fresh = reload > 0
    void aiTaskTypes(accountId, fresh).then((found) => current && setTypes(found))
    void assistantVersion(accountId, fresh).then((v) => current && setAssistant(v))
    return () => {
      current = false
    }
  }, [accountId, reload])

  const set = (key: string, value: string | number | undefined): void => {
    const all = usePrefs.getState().aiOptions
    const next = { ...all[accountId] }
    if (value === undefined || value === '') delete next[key]
    else next[key] = value
    usePrefs.getState().set({ aiOptions: { ...all, [accountId]: next } })
  }

  const tools = types ? toolTypes(types) : []
  const shared = types ? sharedOptions(types) : []
  const toolNames = tools.map((tool) => tool.name).join(', ')

  return (
    <div className="ai-settings">
      <div className="ai-settings-head">
        {label && <div className="sr-title">{label}</div>}
        <button
          className="btn btn-tertiary small"
          title={t('ai.checkAgainTitle')}
          onClick={() => setReload((r) => r + 1)}
        >
          <RefreshCw size={13} /> {t('ai.checkAgain')}
        </button>
      </div>
      {!types ? (
        <p className="help">{t('ai.asking')}</p>
      ) : !tools.length ? (
        <p className="help">{t('ai.none')}</p>
      ) : (
        <>
          {shared.length ? (
            shared.map((o) => (
              <OptionRow key={o.key} option={o} value={options?.[o.key]} onChange={(v) => set(o.key, v)} />
            ))
          ) : (
            <p className="help">{t('ai.noModelChoice')}</p>
          )}
          <div className="setting-row">
            <div className="sr-label">
              <div className="sr-title">{t('ai.canDo.title')}</div>
              <div className="sr-sub">
                {assistant !== null
                  ? t('ai.canDo.withChat', { version: assistant, count: tools.length, tools: toolNames })
                  : t('ai.canDo.noChat', { count: tools.length, tools: toolNames })}
              </div>
            </div>
            <button
              className="btn btn-tertiary small"
              onClick={() => {
                onClose()
                showAssistant(accountId)
              }}
            >
              {t('common:actions.open')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** Hubbub's own words for the options it knows, by the option's key on the server */
const HELP = { model: 'ai.help.model', max_tokens: 'ai.help.maxTokens' } as const

const helpKey = (key: string): (typeof HELP)[keyof typeof HELP] | undefined =>
  Object.hasOwn(HELP, key) ? HELP[key as keyof typeof HELP] : undefined

function OptionRow({
  option,
  value,
  onChange
}: {
  option: SharedOption
  value: string | number | undefined
  onChange: (value: string | number | undefined) => void
}) {
  const { t } = useTranslation(['settings', 'common'])
  const help = helpKey(option.key)
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{option.name}</div>
        <div className="sr-sub">{help ? t(help) : option.description}</div>
      </div>
      {option.type === 'Enum' ? (
        <select
          className="input ai-option"
          value={value === undefined ? '' : String(value)}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">
            {option.serverDefault !== undefined
              ? t('ai.serverDefaultIs', { value: option.serverDefault })
              : t('ai.serverDefault')}
          </option>
          {option.values.map((v) => (
            <option key={v.value} value={v.value}>
              {v.name}
            </option>
          ))}
        </select>
      ) : (
        <NumberOption
          value={typeof value === 'number' ? value : undefined}
          placeholder={
            option.serverDefault !== undefined ? String(option.serverDefault) : t('ai.serverDefault')
          }
          onChange={onChange}
        />
      )}
    </div>
  )
}

function NumberOption({
  value,
  placeholder,
  onChange
}: {
  value: number | undefined
  placeholder: string
  onChange: (value: number | undefined) => void
}) {
  const [draft, setDraft] = useState(value === undefined ? '' : String(value))
  const commit = (): void => {
    const n = Math.round(Number(draft))
    if (!draft.trim() || !Number.isFinite(n) || n <= 0) {
      setDraft('')
      onChange(undefined)
    } else {
      setDraft(String(n))
      onChange(n)
    }
  }
  return (
    <input
      className="input ai-option"
      type="number"
      min={1}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}
