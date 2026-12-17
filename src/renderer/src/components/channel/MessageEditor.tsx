import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Blocks, CalendarClock, Check, Smile, X } from 'lucide-react'
import { formatShortcut, type FormatKind } from '@renderer/lib/markdown-format'
import { calendarOn } from '@renderer/sync/calendar-access'
import { EmojiPopover } from '../common/EmojiPopover'
import { anchorFrom, type Anchor } from '../common/Menu'
import { OfferTimes } from '../common/OfferTimes'
import { autosize, FormatButtons, formatField } from './FormatBar'
import { SmartPicker } from './SmartPicker'

const isMac = window.hubbub.platform === 'darwin'

/** A message being edited, in its place in the conversation: the message box's formatting bar, emoji,
 *  Smart Picker and Offer times, with Cancel (Esc) and Save (Enter) at the end of it */
export function MessageEditor({
  accountId,
  initial,
  onSave,
  onCancel
}: {
  accountId: string
  initial: string
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [value, setValue] = useState(initial)
  const [emoji, setEmoji] = useState<Anchor | null>(null)
  const [picker, setPicker] = useState<Anchor | null>(null)
  const [offer, setOffer] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => autosize(ref.current), [value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  const changed = value.trim() !== initial.trim()
  const canSave = !!value.trim() && changed
  // Saving what wasn't changed only closes the editor, so the message isn't marked as edited
  const save = (): void => {
    if (!value.trim()) return
    if (changed) onSave(value)
    else onCancel()
  }

  const format = (kind: FormatKind): void => {
    if (ref.current) formatField(ref.current, value, kind, setValue)
  }

  const insertText = (text: string): void => {
    const el = ref.current
    const pos = el?.selectionStart ?? value.length
    setValue(value.slice(0, pos) + text + value.slice(el?.selectionEnd ?? pos))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(pos + text.length, pos + text.length)
    })
  }

  return (
    <div
      className="edit-box"
      onKeyDown={(e) => {
        // Not from the emoji picker, which is elsewhere in the page and closes on Esc itself
        if (!e.currentTarget.contains(e.target as Node) || e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          onCancel()
          return
        }
        // Enter saves from the field and the formatting buttons too (Space presses those); Cancel and
        // Save do what they say
        if (e.key === 'Enter' && !e.shiftKey && !(e.target as Element).closest('.edit-actions')) {
          e.preventDefault()
          save()
        }
      }}
    >
      <div className="composer">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          aria-label={t('composer.edit.field')}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            const shortcut = formatShortcut(e, isMac)
            if (shortcut) {
              e.preventDefault()
              format(shortcut)
            }
          }}
        />
        <div className="composer-toolbar">
          <FormatButtons onFormat={format} />
          <span className="sep" />
          <button
            className={`icon-btn small${emoji ? ' active' : ''}`}
            title={t('composer.emoji')}
            onClick={(e) => setEmoji(anchorFrom(e.currentTarget))}
          >
            <Smile size={16} />
          </button>
          <button
            className={`icon-btn small${picker ? ' active' : ''}`}
            title={t('composer.smartPicker')}
            onClick={(e) => setPicker(anchorFrom(e.currentTarget))}
          >
            <Blocks size={16} />
          </button>
          {calendarOn(accountId) && (
            <button
              className="icon-btn small"
              title={t('composer.offerTimes')}
              onClick={() => setOffer(true)}
            >
              <CalendarClock size={16} />
            </button>
          )}
          <span className="spacer" />
          <span className="edit-actions">
            <button
              className="btn btn-tertiary edit-cancel"
              title={t('composer.edit.cancel')}
              aria-label={t('composer.edit.cancelLabel')}
              aria-keyshortcuts="Escape"
              onClick={onCancel}
            >
              <X size={16} /> {t('common:actions.cancel')}
            </button>
            <button
              className="send-btn edit-save"
              title={t('composer.edit.save')}
              aria-label={t('composer.edit.saveLabel')}
              aria-keyshortcuts="Enter"
              disabled={!canSave}
              onClick={save}
            >
              <Check size={16} /> {t('common:actions.save')}
            </button>
          </span>
        </div>
      </div>
      {emoji && <EmojiPopover anchor={emoji} onClose={() => setEmoji(null)} onSelect={insertText} />}
      {/* As in the message box: a link on its own, times on a line of their own */}
      {picker && (
        <SmartPicker
          accountId={accountId}
          anchor={picker}
          onClose={() => setPicker(null)}
          onPick={(url) => {
            setPicker(null)
            const before = value.slice(0, ref.current?.selectionStart ?? value.length)
            insertText(`${before && !/\s$/.test(before) ? ' ' : ''}${url} `)
          }}
        />
      )}
      {offer && (
        <OfferTimes
          accountId={accountId}
          onClose={() => setOffer(false)}
          onInsert={(text) => {
            const before = value.slice(0, ref.current?.selectionStart ?? value.length)
            insertText(`${before && !/\n$/.test(before) ? '\n' : ''}${text}`)
          }}
        />
      )}
    </div>
  )
}
