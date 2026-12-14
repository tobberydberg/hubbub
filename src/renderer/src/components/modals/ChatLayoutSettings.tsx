import { useTranslation } from 'react-i18next'
import { BUBBLE_THEMES, chatStyleClass, type ChatLayout } from '@renderer/lib/chat-style'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../common/Modal'

// Settings → Appearance → Conversations: the layout (Standard, Teams' with your own messages on the right,
// or Newsgroup, Mattermost's with everyone on the left), boxes around messages, and the boxes' colours, each shown as your box and someone else's.

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

export function ChatLayoutSettings() {
  const { t } = useTranslation('settings')
  const layout = usePrefs((s) => s.chatLayout)
  const bubbles = usePrefs((s) => s.chatBubbles)
  const theme = usePrefs((s) => s.bubbleTheme)
  const set = usePrefs((s) => s.set)
  return (
    <>
      <Row title={t('chatLayout.layout.title')} sub={t('chatLayout.layout.sub')}>
        <select
          className="setting-select"
          value={layout}
          onChange={(e) => set({ chatLayout: e.target.value as ChatLayout })}
        >
          <option value="teams">{t('chatLayout.layout.teams')}</option>
          <option value="standard">{t('chatLayout.layout.standard')}</option>
        </select>
      </Row>
      <Row title={t('chatLayout.bubbles.title')} sub={t('chatLayout.bubbles.sub')}>
        <Toggle on={bubbles} onChange={(v) => set({ chatBubbles: v })} />
      </Row>
      {bubbles && (
        <div className="bubble-themes" role="radiogroup" aria-label={t('chatLayout.bubbles.colours')}>
          {BUBBLE_THEMES.map((id) => (
            <button
              key={id}
              role="radio"
              aria-checked={theme === id}
              className={`bubble-theme-card${theme === id ? ' selected' : ''}`}
              onClick={() => set({ bubbleTheme: id })}
            >
              <span className={`bubble-swatch ${chatStyleClass(layout, true, id)}`}>
                <span className="bubble-swatch-other">{t('chatLayout.bubbles.sampleOther')}</span>
                <span className="bubble-swatch-own">{t('chatLayout.bubbles.sampleOwn')}</span>
              </span>
              <span className="tc-name">{t(`bubbles.${id}`)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
