import { useEffect, useState } from 'react'
import { CloudUpload, Laptop, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { OutsideCopy } from '@shared/ipc'
import {
  discardOutsideCopy,
  followOutsideCopies,
  saveOutsideCopy,
  useOutsideCopies
} from '@renderer/sync/files-outside'
import { ErrorBoundary } from '../common/ErrorBoundary'

// Files opened in this computer's own app and changed there: a card for each, bottom right, offering to
// save the changes to Nextcloud as a new version. When someone changed the file in Nextcloud meanwhile (or
// it's gone), it's never overwritten: the changes can be saved as a copy next to it. "Not now" hides the
// card until the next change; changes not saved are offered again when Hubbub starts.

type Step = 'ask' | 'saving' | 'conflict' | 'gone' | 'discard'

/** The cards, on their own should they fail */
export function EditedCopiesHost() {
  const { t } = useTranslation('files')
  return (
    <ErrorBoundary part="Files changed on this computer" label={t('filesOpen.region')} quiet>
      <EditedCopies />
    </ErrorBoundary>
  )
}

export function EditedCopies() {
  const { t } = useTranslation('files')
  const copies = useOutsideCopies((s) => s.copies)
  /** Cards put off, by copy and when it last changed */
  const [later, setLater] = useState<Set<string>>(new Set())
  useEffect(() => followOutsideCopies(), [])
  const shown = copies.filter((c) => c.edited && !later.has(laterKey(c)))
  if (!shown.length) return null
  return (
    <div className="edited-copies" role="region" aria-label={t('filesOpen.region')}>
      {shown.map((c) => (
        <EditedCopy key={c.id} copy={c} onLater={() => setLater((s) => new Set(s).add(laterKey(c)))} />
      ))}
    </div>
  )
}

const laterKey = (c: OutsideCopy): string => `${c.id}:${c.changedAt ?? 0}`

function EditedCopy({ copy, onLater }: { copy: OutsideCopy; onLater: () => void }) {
  const { t } = useTranslation('files')
  const [step, setStep] = useState<Step>('ask')
  const save = async (asCopy: boolean): Promise<void> => {
    const before = step
    setStep('saving')
    const result = await saveOutsideCopy(copy, asCopy)
    // Saved: the card goes with the change; else what the server said, or as it was
    setStep(result?.status === 'conflict' ? 'conflict' : result?.status === 'gone' ? 'gone' : before)
  }
  const text =
    step === 'conflict'
      ? [t('filesOpen.conflict', { name: copy.name }), t('filesOpen.conflictSub')]
      : step === 'gone'
        ? [t('filesOpen.gone', { name: copy.name }), t('filesOpen.goneSub')]
        : step === 'discard'
          ? [t('filesOpen.discardTitle', { name: copy.name }), t('filesOpen.discardSub')]
          : [t('filesOpen.changed', { name: copy.name }), t('filesOpen.changedSub')]
  return (
    <div className={`edited-copy ${step}`} role="alert">
      <span className="edited-copy-icon">
        <Laptop size={18} />
      </span>
      <div className="edited-copy-body">
        <div className="edited-copy-title">{text[0]}</div>
        <div className="edited-copy-sub">{text[1]}</div>
        <div className="edited-copy-actions">
          {step === 'discard' ? (
            <>
              <button className="btn small btn-danger" onClick={() => discardOutsideCopy(copy)}>
                {t('filesOpen.discardYes')}
              </button>
              <button className="btn small btn-tertiary" onClick={() => setStep('ask')}>
                {t('filesOpen.back')}
              </button>
            </>
          ) : step === 'conflict' || step === 'gone' ? (
            <>
              <button className="btn small btn-primary" onClick={() => void save(true)}>
                <CloudUpload size={15} /> {t('filesOpen.saveCopy')}
              </button>
              <button className="btn small btn-tertiary" onClick={() => setStep('discard')}>
                {t('filesOpen.discard')}
              </button>
            </>
          ) : (
            <>
              <button
                className="btn small btn-primary"
                disabled={step === 'saving'}
                onClick={() => void save(false)}
              >
                <CloudUpload size={15} /> {step === 'saving' ? t('filesOpen.saving') : t('filesOpen.save')}
              </button>
              <button
                className="btn small btn-tertiary"
                disabled={step === 'saving'}
                onClick={() => setStep('discard')}
              >
                {t('filesOpen.discard')}
              </button>
            </>
          )}
        </div>
      </div>
      <button className="icon-btn small" title={t('filesOpen.later')} onClick={onLater}>
        <X size={15} />
      </button>
    </div>
  )
}
