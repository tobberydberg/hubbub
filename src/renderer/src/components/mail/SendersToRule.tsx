import { useEffect, useState } from 'react'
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
  const what = addresses.length === 1 ? addresses[0] : `${addresses.length} senders`

  return (
    <Modal
      title={`Add ${what} to a mail rule`}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!ready || busy || (choice === 'new' && !name.trim())}
            onClick={() => void save()}
          >
            {busy ? 'Saving…' : 'Add'}
          </button>
        </>
      }
    >
      {addresses.length > 1 && <p className="str-who">{addresses.join(', ')}</p>}
      {state?.status === 'loading' && <p className="imap-note">Reading your mail rules…</p>}
      {state?.status === 'error' && (
        <p className="imap-note error">{state.error} The mail rules are set up in Settings → Mail.</p>
      )}
      {ready && (
        <div className="str-list">
          {state.rules.map((r) => (
            <label key={r.id} className={`str-rule${choice === r.id ? ' on' : ''}`}>
              <input type="radio" name="rule" checked={choice === r.id} onChange={() => setChoice(r.id)} />
              <span>
                <span className="str-name">
                  {r.name}
                  {!r.enabled && ' (off)'}
                </span>
                <span className="str-what">{describeRule(r)}</span>
              </span>
            </label>
          ))}
          <label className={`str-rule${choice === 'new' ? ' on' : ''}`}>
            <input type="radio" name="rule" checked={choice === 'new'} onChange={() => setChoice('new')} />
            <span className="str-new">
              <span className="str-name">A new rule</span>
              {choice === 'new' && (
                <>
                  <input
                    className="input"
                    placeholder="Rule name"
                    value={name}
                    autoFocus
                    onChange={(e) => setName(e.target.value)}
                  />
                  <input
                    className="input"
                    list="str-folders"
                    placeholder="Move their mail to this folder (optional)"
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
          <p className="imap-note">
            The {addresses.length === 1 ? 'address goes' : 'addresses go'} into the rule’s “From is”
            condition. Change what the rule does in Settings → Mail.
          </p>
        </div>
      )}
    </Modal>
  )
}
