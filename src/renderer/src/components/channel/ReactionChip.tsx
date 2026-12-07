import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import { useApp } from '@renderer/store/app'

// A reaction under a message ("👍 3"); hovering it shows who reacted, as in Mattermost.

const cache = new Map<string, Promise<string[]>>()

/** Names of who reacted with an emoji; cached until the count changes */
function whoReacted(
  accountId: string,
  token: string,
  messageId: number,
  emoji: string,
  count: number
): Promise<string[]> {
  const key = `${accountId}/${token}/${messageId}/${emoji}/${count}`
  let names = cache.get(key)
  if (!names) {
    const selfId = useApp.getState().accounts[accountId]?.user?.id
    names = talk(accountId)
      .reactionsOf(token, messageId, emoji)
      .then((data) =>
        (Array.isArray(data) ? [] : (data[emoji] ?? []))
          .sort((a, b) => a.timestamp - b.timestamp)
          .map((r) =>
            r.actorType === 'users' && r.actorId === selfId
              ? t('chat:reactions.you')
              : r.actorDisplayName || t('chat:guest')
          )
      )
    names.catch(() => cache.delete(key))
    cache.set(key, names)
  }
  return names
}

/** "You", "Alice and Bob", "Alice, Bob and Carol", "Alice, Bob and 4 others" */
export function reactorText(names: string[], count: number): string {
  const listed = names.length ? names : []
  const others = Math.max(0, count - Math.min(listed.length, 10))
  const shown = listed.slice(0, 10)
  if (!shown.length) return t('chat:reactions.people', { count })
  if (others > 0) return t('chat:reactions.andOthers', { names: shown.join(', '), count: others })
  if (shown.length === 1) return shown[0]
  return t('chat:reactions.and', { names: shown.slice(0, -1).join(', '), last: shown[shown.length - 1] })
}

export function ReactionChip({
  accountId,
  token,
  messageId,
  emoji,
  count,
  self,
  onToggle
}: {
  accountId: string
  token: string
  messageId: number
  emoji: string
  count: number
  self: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation('chat')
  const ref = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)

  const show = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const at = { x: r.left + r.width / 2, y: r.top }
      setTip({ text: '…', ...at })
      void whoReacted(accountId, token, messageId, emoji, count)
        .then((names) => setTip((tip) => (tip ? { ...tip, text: reactorText(names, count) } : tip)))
        .catch(() => setTip((tip) => (tip ? { ...tip, text: reactorText([], count) } : tip)))
    }, 350)
  }
  const hide = (): void => {
    if (timer.current) clearTimeout(timer.current)
    setTip(null)
  }

  return (
    <>
      <button
        ref={ref}
        className={`reaction${self ? ' self' : ''}`}
        onClick={() => {
          hide()
          onToggle()
        }}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        <span className="emoji">{emoji}</span>
        {count}
      </button>
      {tip &&
        createPortal(
          <div className="reaction-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
            <span className="reaction-tip-emoji">{emoji}</span>
            <span>
              {tip.text}
              {tip.text !== '…' && <span className="reaction-tip-sub"> {t('reactions.reacted')}</span>}
            </span>
          </div>,
          ref.current?.ownerDocument.body ?? document.body
        )}
    </>
  )
}
