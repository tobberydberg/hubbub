import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  FEATURES,
  featureDescription,
  featureName,
  featureNeeds,
  isOn,
  type FeatureId
} from '@renderer/lib/features'
import { SEARCH_PARTS, type SearchPart } from '@renderer/lib/search-parts'
import { toolTypes } from '@renderer/lib/ai-tasks'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { aiTaskTypes } from '@renderer/sync/ai'
import { hasNotes, hasWhiteboard, useAnyHasTalk } from '@renderer/sync/features'
import { needsTalk, serverHasTalk } from '@renderer/lib/server-parts'
import { Toggle } from '../common/Modal'

// Settings → Features: each part of Hubbub besides the chat, on or off for all servers. A part that needs
// a Nextcloud app says which servers don't have it, where it doesn't show even when on. The menu bar icon
// is switched the same way, in Settings → Desktop; what the search at the top covers is in Settings → Search.

/** The servers that don't have what a part needs, by name; none for parts every server has */
function useMissingOn(id: FeatureId): string[] {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const [asked, setAsked] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (id !== 'whiteboard' && id !== 'assistant') return
    let current = true
    for (const accountId of order) {
      const check =
        id === 'whiteboard'
          ? hasWhiteboard(accountId)
          : aiTaskTypes(accountId).then((t) => toolTypes(t).length > 0)
      void check.then((has) => current && setAsked((a) => ({ ...a, [accountId]: has })))
    }
    return () => {
      current = false
    }
  }, [id, order])
  return order
    .filter((accountId) => {
      const a = accounts[accountId]
      if (needsTalk(id)) return !serverHasTalk(a)
      if (!a?.caps) return false
      if (id === 'notes') return !hasNotes(accountId)
      if (id === 'whiteboard' || id === 'assistant') return asked[accountId] === false
      return false
    })
    .map((accountId) => accounts[accountId]!.info.label)
}

export function FeatureRow({ id }: { id: FeatureId }) {
  const { t } = useTranslation('settings')
  const feature = FEATURES.find((f) => f.id === id)!
  const on = usePrefs((s) => isOn(s.features, id))
  const set = usePrefs((s) => s.set)
  const missing = useMissingOn(id)
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{featureName(id)}</div>
        <div className="sr-sub">{featureDescription(id)}</div>
        {on && missing.length > 0 && (
          <div className="sr-sub feature-missing">
            {t('featureSettings.missing', { servers: missing.join(', '), needs: featureNeeds(feature) })}
          </div>
        )}
      </div>
      <Toggle on={on} onChange={(v) => set({ features: { ...usePrefs.getState().features, [id]: v } })} />
    </div>
  )
}

/** The servers without Talk, by name: the chat and calls don't show for them */
function WithoutTalk() {
  const { t } = useTranslation('settings')
  const names = useApp((s) =>
    s.accountOrder
      .filter((id) => s.accounts[id] && !serverHasTalk(s.accounts[id]))
      .map((id) => s.accounts[id]!.info.label)
      .join(', ')
  )
  if (!names) return null
  return <p className="settings-intro feature-missing">{t('noTalk.withoutTalk', { servers: names })}</p>
}

export function FeatureSettings() {
  const { t } = useTranslation('settings')
  return (
    <>
      <p className="settings-intro">{t('featureSettings.intro')}</p>
      <WithoutTalk />
      {FEATURES.filter((f) => f.id !== 'menubar').map((f) => (
        <FeatureRow key={f.id} id={f.id} />
      ))}
    </>
  )
}

/** What the search at the top of the window covers: the parts that are on, unless left out here */
export function SearchSettings() {
  const { t } = useTranslation(['settings', 'common'])
  const features = usePrefs((s) => s.features)
  const chosen = usePrefs((s) => s.searchParts)
  const set = usePrefs((s) => s.set)
  // Conversations and messages only when a server has Talk
  const talk = useAnyHasTalk()
  const parts = SEARCH_PARTS.filter(
    (p) => (!p.feature || isOn(features, p.feature)) && (p.id !== 'messages' || talk)
  )
  return (
    <>
      {parts.map((p) => (
        <div key={p.id} className="setting-row">
          <div className="sr-label">
            <div className="sr-title">
              {p.id === 'messages' ? t('featureSettings.searchMessages') : t(`common:apps.${p.id}`)}
            </div>
          </div>
          <Toggle
            on={chosen[p.id] !== false}
            onChange={(v) =>
              set({
                searchParts: { ...usePrefs.getState().searchParts, [p.id]: v } as Record<SearchPart, boolean>
              })
            }
          />
        </div>
      ))}
    </>
  )
}
