import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { labelChips } from '@renderer/lib/mail-labels'
import { useLabelColors, useLabelDisplay } from '@renderer/sync/mail-labels'

// A message's labels as chips in their colours, each with a dot: three at most, then "+N", which names
// the rest when pointed at.

export function LabelChips({
  accountId,
  labels,
  max = 3
}: {
  accountId: string
  /** The mail account and keyword of each */
  labels: { account: string; keyword: string }[]
  max?: number
}) {
  const { t } = useTranslation('mail')
  const colorOf = useLabelColors(accountId)
  const nameOf = useLabelDisplay()
  if (!labels.length) return null
  const { shown, more } = labelChips(labels, max)
  const rest = more.map((l) => nameOf(l.account, l.keyword)).join(', ')
  return (
    <>
      {shown.map((l) => (
        <LabelChip
          key={`${l.account}\n${l.keyword}`}
          name={nameOf(l.account, l.keyword)}
          color={colorOf(l.account, l.keyword)}
        />
      ))}
      {more.length > 0 && (
        <span className="mail-label more" title={rest} aria-label={t('labelUx.more', { names: rest })}>
          +{more.length}
        </span>
      )}
    </>
  )
}

export function LabelChip({ name, color }: { name: string; color: string }) {
  return (
    <span className="mail-label" style={{ '--label-color': color } as CSSProperties}>
      <span className="mail-label-dot" />
      {name}
    </span>
  )
}

/** A label's colour as a dot (in menus and lists of labels) */
export function LabelDot({ color, size }: { color: string; size?: number }) {
  return (
    <span
      className="label-dot"
      style={{ background: color, ...(size ? { width: size, height: size } : {}) }}
      aria-hidden
    />
  )
}
