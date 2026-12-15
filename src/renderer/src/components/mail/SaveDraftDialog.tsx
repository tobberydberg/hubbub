import { useContext, useEffect, useEffectEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { closeKind } from '@renderer/lib/mail-close'
import type { Compose } from '@renderer/store/mail'
import { Modal } from '../common/Modal'
import { PortalDocument } from '../common/Menu'

// "Save this draft?": asked when a message with something unsaved in it is closed (see sync/mail-close.ts).
// Enter saves it, Esc goes back to writing.

export function SaveDraftDialog({
  c,
  onCancel,
  onDiscard,
  onSave
}: {
  c: Compose
  onCancel: () => void
  onDiscard: () => void
  onSave: () => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const doc = useContext(PortalDocument) ?? document
  const { kind, name } = closeKind(c)

  // Enter anywhere in it but on another button is Save draft
  const save = useEffectEvent(onSave)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || e.isComposing) return
      const on = e.target as Element | null
      if (on?.closest?.('button') && !on.closest('.save-draft-save')) return
      e.preventDefault()
      e.stopPropagation()
      save()
    }
    doc.addEventListener('keydown', onKey, true)
    return () => doc.removeEventListener('keydown', onKey, true)
  }, [doc])

  return (
    <Modal
      title={t('closeDraft.title')}
      onClose={onCancel}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onCancel}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-tertiary save-draft-discard" onClick={onDiscard}>
            {t('closeDraft.discard')}
          </button>
          <button className="btn btn-primary save-draft-save" autoFocus onClick={onSave}>
            {t('closeDraft.save')}
          </button>
        </>
      }
    >
      <p className="modal-text">{t(`closeDraft.${kind}${name ? '' : 'NoName'}`, { name })}</p>
    </Modal>
  )
}
