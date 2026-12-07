import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { describeRule } from '@renderer/lib/sieve-rules'
import { setApp, type ModalState } from '@renderer/store/app'
import { updateContacts } from '@renderer/store/contacts'
import { useMailRules } from '@renderer/store/mail-rules'
import { addSendersToRule, loadMailRules } from '@renderer/sync/mail-rules'
import { Modal } from '../common/Modal'

// Adding senders (from Contacts: suggested ones, or a contact's addresses) to a mail rule: one of the
// rules, which gets them in its "From is" condition, or a new rule, which can also move their mail to a
// folder. The rule can be refined afterwards in Settings → Mail.

const close = (): void => setApp({ modal: null })

export function SendersToRuleModal({ modal }: { modal: Extract<ModalState, { type: 'senders-to-rule' }> }) {
  const { t } = useTranslation(['mail', 'common'])
  const { accountId, addresses } = modal
  const state = useMailRules((s) => s.accounts[accountId])
  const [choice, setChoice] = useState<string>('new')
  const [name, setName] = useState(addresses.length === 1 ? addresses[0] : '')
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (state?.status !== 'ready') void loadMailRules(accountId)
    // Once, when opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])

  const ready = state?.status === 'ready'
  const save = async (): Promise<void> => {
    setBusy(true)
    const ok = await addSendersToRule(
      accountId,
      addresses,
      choice === 'new' ? { name: name.trim(), folder: folder.trim() || undefined } : { id: choice }
    )
    setBusy(false)
    if (!ok) return
    // The ticked suggestions are done
    updateContacts(accountId, (c) => {
      c.picked = []
    })
    close()
  }

  return (
    <Modal
      title={
        addresses.length === 1
          ? t('sendersToRule.titleOne', { address: addresses[0] })
          : t('sendersToRule.titleMany', { count: addresses.length })
      }
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready || busy || (choice === 'new' && !name.trim())}
            onClick={() => void save()}
          >
            {busy ? t('common:status.saving') : t('common:actions.add')}
          </button>
        </>
      }
    >
      {addresses.length > 1 && <p className="str-who">{addresses.join(', ')}</p>}
      {state?.status === 'loading' && <p className="imap-note">{t('sendersToRule.reading')}</p>}
      {state?.status === 'error' && (
        <p className="imap-note error">{t('sendersToRule.error', { error: state.error })}</p>
      )}
      {ready && (
        <div className="str-list">
          {state.rules.map((r) => (
            <label key={r.id} className={`str-rule${choice === r.id ? ' on' : ''}`}>
              <input type="radio" name="rule" checked={choice === r.id} onChange={() => setChoice(r.id)} />
              <span>
                <span className="str-name">
                  {r.name}
                  {!r.enabled && ` ${t('sendersToRule.off')}`}
                </span>
                <span className="str-what">{describeRule(r)}</span>
              </span>
            </label>
          ))}
          <label className={`str-rule${choice === 'new' ? ' on' : ''}`}>
            <input type="radio" name="rule" checked={choice === 'new'} onChange={() => setChoice('new')} />
            <span className="str-new">
              <span className="str-name">{t('sendersToRule.newRule')}</span>
              {choice === 'new' && (
                <>
                  <input
                    className="input"
                    placeholder={t('sendersToRule.ruleName')}
                    value={name}
                    autoFocus
                    onChange={(e) => setName(e.target.value)}
                  />
                  <input
                    className="input"
                    list="str-folders"
                    placeholder={t('sendersToRule.moveTo')}
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                  />
                  <datalist id="str-folders">
                    {state.folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </>
              )}
            </span>
          </label>
          <p className="imap-note">{t('sendersToRule.note', { count: addresses.length })}</p>
        </div>
      )}
    </Modal>
  )
}
