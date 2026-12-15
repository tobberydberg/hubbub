import { useContext, useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { firstField, trapTab, useRestoreFocus } from './focus'
import { PortalDocument } from './Menu'

interface Props {
  title?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'small' | 'large'
}

/** The dialogs open now, the newest last: only that one answers Escape */
const open: symbol[] = []

/**
 * A dialog: Tab stays inside it, it starts in its first field (or on itself, so a screen reader reads its
 * title), Escape or a click beside it closes it, and the focus goes back to what opened it. Its title
 * names it, and its first `.modal-text` describes it.
 */
export function Modal({ title, onClose, children, footer, size }: Props) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  const [me] = useState(() => Symbol('modal'))
  // Opened from the popped-out call, it shows in that window
  const doc = useContext(PortalDocument) ?? document
  useRestoreFocus(ref, doc)

  useEffect(() => {
    open.push(me)
    const el = ref.current
    if (el) {
      // Started in a field already (autoFocus), or a dialog opened from inside this one: leave it
      if (!el.contains(doc.activeElement)) (firstField(el) ?? el).focus({ preventScroll: true })
      // Named by its title, or by a heading of its own when it draws one; described by its text
      const heading = title ? null : el.querySelector('h1, h2, h3')
      if (heading) {
        heading.id ||= `${id}-title`
        el.setAttribute('aria-labelledby', heading.id)
      }
      const text = el.querySelector('.modal-text')
      if (text) {
        text.id ||= `${id}-text`
        el.setAttribute('aria-describedby', text.id)
      }
    }
    return () => void open.splice(open.indexOf(me), 1)
    // Once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Listened for once, calling the latest onClose: added again on every render, an Escape that makes what's
  // behind it render first (Mail's own Escape) would find no listener at all
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = ref.current
      if (e.key !== 'Escape' || !el || open[open.length - 1] !== me) return
      e.stopPropagation()
      close()
    }
    doc.addEventListener('keydown', onKey)
    return () => doc.removeEventListener('keydown', onKey)
  }, [me, doc])

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`modal ${size ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? `${id}-title` : undefined}
        tabIndex={-1}
        onKeyDown={(e) => {
          // Not for what is only drawn inside it (a dialog or a menu opened from this one)
          if (ref.current?.contains(e.target as Node)) trapTab(e, ref.current)
        }}
      >
        {title && (
          <div className="modal-header">
            <h2 id={`${id}-title`}>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label={t('actions.close')}>
              <X size={20} />
            </button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    doc.body
  )
}

export function Toggle({
  on,
  onChange,
  disabled,
  label
}: {
  on: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  /** Its name, where no setting row or label around it names it */
  label?: string
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const id = useId()
  // A switch is named by the setting it sits in: the row's title (Settings), for screen readers
  useEffect(() => {
    const el = ref.current
    if (!el || el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) return
    const title = el.closest('.setting-row')?.querySelector<HTMLElement>('.sr-title')
    if (!title) return
    title.id ||= `${id}-name`
    el.setAttribute('aria-labelledby', title.id)
  }, [id])
  return (
    <button
      ref={ref}
      className={`toggle${on ? ' on' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  )
}
