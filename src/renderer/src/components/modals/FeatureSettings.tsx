import { useEffect, useState } from 'react'
import { FEATURES, isOn, type FeatureId } from '@renderer/lib/features'
import { SEARCH_PARTS, type SearchPart } from '@renderer/lib/search-parts'
import { toolTypes } from '@renderer/lib/ai-tasks'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { aiTaskTypes } from '@renderer/sync/ai'
import { hasNotes, hasWhiteboard } from '@renderer/sync/features'
import { Toggle } from '../common/Modal'

// Settings → Features: each part of Hubbub besides the chat, on or off for all servers. A part that needs
// a Nextcloud app says which servers don't have it, where it doesn't show even when on.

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
      if (!a?.caps) return false
      if (id === 'notes') return !hasNotes(accountId)
      if (id === 'whiteboard' || id === 'assistant') return asked[accountId] === false
      return false
    })
    .map((accountId) => accounts[accountId]!.info.label)
}

function FeatureRow({ id }: { id: FeatureId }) {
  const feature = FEATURES.find((f) => f.id === id)!
  const on = usePrefs((s) => isOn(s.features, id))
  const set = usePrefs((s) => s.set)
  const missing = useMissingOn(id)
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{feature.name}</div>
        <div className="sr-sub">{feature.description}</div>
        {on && missing.length > 0 && (
          <div className="sr-sub feature-missing">
            Not on {missing.join(', ')}: the server doesn’t have {feature.needs}.
          </div>
        )}
      </div>
      <Toggle on={on} onChange={(v) => set({ features: { ...usePrefs.getState().features, [id]: v } })} />
    </div>
  )
}

export function FeatureSettings() {
  return (
    <>
      <p className="settings-intro">
        Choose what Hubbub shows besides the chat and calls. A part that’s off doesn’t show anywhere and does
        nothing in the background. This is for all servers.
      </p>
      {FEATURES.map((f) => (
        <FeatureRow key={f.id} id={f.id} />
      ))}
      <SearchSettings />
    </>
  )
}

/** What the search at the top of the window covers: the parts that are on, unless left out here */
function SearchSettings() {
  const features = usePrefs((s) => s.features)
  const chosen = usePrefs((s) => s.searchParts)
  const set = usePrefs((s) => s.set)
  const parts = SEARCH_PARTS.filter((p) => !p.feature || isOn(features, p.feature))
  return (
    <>
      <h3 className="settings-subhead">Search</h3>
      <p className="settings-intro">
        What the search at the top looks through. Parts that are off aren’t searched.
      </p>
      {parts.map((p) => (
        <div key={p.id} className="setting-row">
          <div className="sr-label">
            <div className="sr-title">{p.id === 'messages' ? 'Conversations and messages' : p.name}</div>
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
