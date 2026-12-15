import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LABEL_COLORS, nearestLabelColor } from '@renderer/lib/mail-labels'

// The colours a label can have, as round swatches to click; the one it has (or is nearest to) ticked.

export function LabelColorPicker({ value, onPick }: { value?: string; onPick: (color: string) => void }) {
  const { t } = useTranslation('mail')
  const current = value ? nearestLabelColor(value) : undefined
  return (
    <div className="label-colors" role="group" aria-label={t('labelUx.color')}>
      {LABEL_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          className={`label-color${current === c.id ? ' on' : ''}`}
          style={{ background: c.hex }}
          title={t(`labelUx.colors.${c.id}`)}
          aria-label={t(`labelUx.colors.${c.id}`)}
          aria-pressed={current === c.id}
          onClick={() => onPick(c.hex)}
        >
          {current === c.id && <Check size={11} strokeWidth={3} />}
        </button>
      ))}
    </div>
  )
}
