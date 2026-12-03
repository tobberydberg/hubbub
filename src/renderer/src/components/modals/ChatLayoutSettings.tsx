import { BUBBLE_THEMES, chatStyleClass, type ChatLayout } from '@renderer/lib/chat-style'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../common/Modal'

// Settings → Display, for conversations: the layout (Mattermost's, or Teams' with your own messages on
// the right), boxes around messages, and the boxes' colours, each shown as your box and someone else's.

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
  const layout = usePrefs((s) => s.chatLayout)
  const bubbles = usePrefs((s) => s.chatBubbles)
  const theme = usePrefs((s) => s.bubbleTheme)
  const set = usePrefs((s) => s.set)
  return (
    <>
      <Row
        title="Message layout"
        sub="Standard shows everyone on the left. Teams style puts your own messages on the right."
      >
        <select
          className="setting-select"
          value={layout}
          onChange={(e) => set({ chatLayout: e.target.value as ChatLayout })}
        >
          <option value="standard">Standard</option>
          <option value="teams">Teams style</option>
        </select>
      </Row>
      <Row
        title="Boxes around messages"
        sub="Each message in a rounded box, your own in a colour of their own."
      >
        <Toggle on={bubbles} onChange={(v) => set({ chatBubbles: v })} />
      </Row>
      {bubbles && (
        <div className="bubble-themes" role="radiogroup" aria-label="Box colours">
          {BUBBLE_THEMES.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={theme === t.id}
              className={`bubble-theme-card${theme === t.id ? ' selected' : ''}`}
              onClick={() => set({ bubbleTheme: t.id })}
            >
              <span className={`bubble-swatch ${chatStyleClass(layout, true, t.id)}`}>
                <span className="bubble-swatch-other">Hi!</span>
                <span className="bubble-swatch-own">Hello</span>
              </span>
              <span className="tc-name">{t.label}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
