import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { autosize } from './FormatBar'

export function MessageEditor({
  initial,
  onSave,
  onCancel
}: {
  initial: string
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => autosize(ref.current), [value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  return (
    <div className="edit-box">
      <div className="composer">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onCancel()
            } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (value.trim()) onSave(value)
            }
          }}
        />
      </div>
      <div className="edit-hint">
        <Trans
          t={t}
          i18nKey="composer.editHint"
          components={{
            cancel: <button onClick={onCancel} />,
            save: <button onClick={() => value.trim() && onSave(value)} />
          }}
        />
      </div>
    </div>
  )
}
