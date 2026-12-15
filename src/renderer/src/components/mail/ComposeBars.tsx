import { useShallow } from 'zustand/react/shallow'
import { Maximize2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { saveStatus } from '@renderer/lib/mail-draft'
import { dateLocale } from '@renderer/lib/locale'
import { useMail, type Compose } from '@renderer/store/mail'
import { takeUpCompose } from '@renderer/sync/mail'
import { answerBar, closeFromBar, useCloseAsk } from '@renderer/sync/mail-close'
import { SaveDraftDialog } from './SaveDraftDialog'

// The messages being written that aren't shown in full: the one made smaller, and those put aside (a new
// message started, a draft opened, Hubbub started again, its own window closed). A bar each at the bottom
// of Mail: clicked, the message is taken up where it was left; its X keeps it in Drafts, asking first when
// something in it isn't saved yet (as the composer's X does).

/** What the composer says about saving the draft: "Saving…", "Saved 12:03", "Couldn’t save — retrying" */
export function useSaveLabel(): (c: Compose) => string {
  const { t } = useTranslation(['mail', 'common'])
  return (c) => {
    const status = saveStatus(c)
    switch (status.kind) {
      case 'saving':
        return t('common:status.saving')
      case 'saved':
        return status.at
          ? t('mailUx.status.saved', {
              time: new Date(status.at).toLocaleTimeString(dateLocale(), { timeStyle: 'short' })
            })
          : t('compose.draftSaved')
      case 'retrying':
        return t('mailUx.status.retrying')
      default:
        return ''
    }
  }
}

export function ComposeBars({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const label = useSaveLabel()
  const bars = useMail(
    useShallow((s) => [
      // Not those in windows of their own
      ...s.shelf.filter((c) => c.accountId === accountId && !c.window),
      ...(s.compose?.accountId === accountId && s.compose.minimized ? [s.compose] : [])
    ])
  )
  // "Save this draft?" asked from one of these bars
  const askedId = useCloseAsk((s) => (s.how === 'bar' ? s.id : null))
  const asked = bars.find((c) => c.id === askedId)
  if (!bars.length) return null
  return (
    <div className="mail-compose-bars" role="toolbar" aria-label={t('mailUx.bars.label')}>
      {bars.map((c) => (
        <div key={c.id} className={`mail-compose-bar${c.saved === 'failed' ? ' failed' : ''}`}>
          <button
            className="mail-compose-bar-open"
            title={t('mailUx.bars.goOn')}
            onClick={() => takeUpCompose(c.id)}
          >
            <span className="mail-compose-bar-title">{c.subject || t('sidebar.newMessage')}</span>
            <span className="mail-compose-bar-status">{label(c)}</span>
            <Maximize2 size={14} />
          </button>
          <button
            className="icon-btn small mail-compose-bar-close"
            title={t('mailUx.bars.close')}
            onClick={() => closeFromBar(c.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {asked && (
        <SaveDraftDialog
          c={asked}
          onCancel={() => answerBar('cancel')}
          onDiscard={() => answerBar('discard')}
          onSave={() => answerBar('save')}
        />
      )}
    </div>
  )
}
