import { useEffect, useRef, useState } from 'react'
import { LogIn, Trash2 } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { MsAccountInfo, MsAccountPatch, MsMode, MsPart, MsParts } from '@shared/microsoft'
import { t as tr } from '@renderer/i18n'
import { showToast, useApp } from '@renderer/store/app'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { msErrorText, setAccounts } from '@renderer/sync/microsoft'
import { removeMsAccount, updateMsAccount } from '@renderer/sync/ms-busy'
import { Toggle } from '../common/Modal'
import { Section } from './settings/ui'
import { MsDirectorySetting } from './MsDirectorySetting'

// Settings → Microsoft 365: Outlook.com and Microsoft 365 accounts, signed in in the browser. Each shows
// as its own hub in the left bar, or in one of your servers' Mail, Calendar and Contacts. Signing in needs
// an app registration in Microsoft Entra (its Application ID and tenant), which the page keeps and explains;
// then the sign-in, and the accounts signed in with what each shows.

// Their names are common:apps.<id> (the company directory has a switch of its own, once signed in)
const PARTS: Exclude<MsPart, 'directory'>[] = ['mail', 'calendar', 'contacts']

// Their names are microsoft.mode.<id> and microsoft.mode.<id>Sub
const MODES: MsMode[] = ['hub', 'integrated']

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

function ServerSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  return (
    <select className="setting-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {order.map((id) => (
        <option key={id} value={id}>
          {accounts[id]?.info.label ?? id}
        </option>
      ))}
    </select>
  )
}

export function MicrosoftPage() {
  const { t } = useTranslation(['settings', 'common'])
  const accounts = useMicrosoft((s) => s.accounts)
  const servers = useApp((s) => s.accountOrder)
  const [builtIn, setBuiltIn] = useState('')
  const registration = usePrefs((s) => s.msRegistration)
  const setPrefs = usePrefs((s) => s.set)
  const { clientId } = registration
  const tenant = registration.tenant || 'common'
  const register = (patch: Partial<typeof registration>): void =>
    setPrefs({ msRegistration: { ...registration, ...patch } })
  const [mode, setMode] = useState<MsMode>('hub')
  const [serverId, setServerId] = useState('')
  const [parts, setParts] = useState<MsParts>({ mail: true, calendar: true, contacts: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The account whose sign-in Microsoft refused for want of consent to the company directory
  const [refused, setRefused] = useState<string | null>(null)

  useEffect(() => {
    void window.hubbub.microsoft.builtInClientId().then(setBuiltIn)
  }, [])
  // Accounts signed in before the registration was kept here: theirs is taken over, once (the field can
  // be emptied afterwards)
  const tookOver = useRef(false)
  useEffect(() => {
    if (tookOver.current || !accounts[0]) return
    tookOver.current = true
    const kept = usePrefs.getState()
    if (!kept.msRegistration.clientId)
      kept.set({ msRegistration: { clientId: accounts[0].clientId, tenant: accounts[0].tenant } })
  }, [accounts])
  const server = serverId || servers[0] || ''

  const signIn = async (replaces?: MsAccountInfo): Promise<void> => {
    setBusy(true)
    setError(null)
    setRefused(null)
    try {
      const r = await window.hubbub.microsoft.signIn(
        replaces
          ? {
              clientId: replaces.clientId,
              tenant: replaces.tenant,
              mode: replaces.mode,
              serverId: replaces.serverId,
              parts: replaces.parts,
              replaces: replaces.id
            }
          : { clientId: clientId || builtIn, tenant, mode, serverId: server, parts }
      )
      if (!r.ok) {
        if (r.consent && replaces) setRefused(replaces.id)
        else if (r.error !== 'cancelled') setError(r.error)
      } else setAccounts(await window.hubbub.microsoft.list())
    } catch (err) {
      setError(msErrorText(err))
    } finally {
      setBusy(false)
    }
  }
  // Busy time an account copied into Nextcloud goes when it moves to another server, or goes away
  const busyGone = ({ busyLeft }: { busyLeft: boolean }): void => {
    if (busyLeft) showToast(tr('calendar:source.busyLeft'), 'error')
  }
  const update = async (id: string, patch: MsAccountPatch): Promise<void> =>
    busyGone(await updateMsAccount(id, patch))

  return (
    <div className="ms-settings">
      <Section page="microsoft" id="registration" beta intro={t('microsoft.intro')}>
        <p className="ms-note">{t('microsoft.registrationIntro')}</p>
        <Row
          title={t('microsoft.clientId')}
          sub={builtIn ? t('microsoft.clientIdBuiltIn') : t('microsoft.clientIdOwn')}
        >
          <input
            className="input ms-input"
            placeholder={builtIn || '00000000-0000-0000-0000-000000000000'}
            value={clientId}
            spellCheck={false}
            onChange={(e) => register({ clientId: e.target.value.trim() })}
          />
        </Row>
        <Row title={t('microsoft.tenant')} sub={t('microsoft.tenantSub')}>
          <input
            className="input ms-input"
            value={registration.tenant}
            placeholder="common"
            spellCheck={false}
            onChange={(e) => register({ tenant: e.target.value.trim() })}
          />
        </Row>
        <details className="ms-help">
          <summary>{t('microsoft.help.title')}</summary>
          <ol>
            <li>{t('microsoft.help.step1')}</li>
            <li>{t('microsoft.help.step2')}</li>
            <li>
              <Trans t={t} i18nKey="microsoft.help.step3" components={{ code: <code /> }} />
            </li>
            <li>{t('microsoft.help.step4')}</li>
            <li>{t('microsoft.help.step5')}</li>
            <li>{t('msPeople.helpDirectory')}</li>
            <li>{t('microsoft.help.step6')}</li>
          </ol>
          <p>{t('microsoft.help.tenant')}</p>
        </details>
      </Section>

      <Section page="microsoft" id="sign-in" intro={t('microsoft.signInIntro')}>
        <Row title={t('microsoft.showIt')}>
          <select className="setting-select" value={mode} onChange={(e) => setMode(e.target.value as MsMode)}>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {t(`microsoft.mode.${m}`)}
              </option>
            ))}
          </select>
        </Row>
        <p className="ms-note">{t(`microsoft.mode.${mode}Sub`)}</p>
        <Row title={mode === 'hub' ? t('microsoft.keptWith') : t('microsoft.inPartsOf')}>
          <ServerSelect value={server} onChange={setServerId} />
        </Row>
        <div className="ms-parts">
          {PARTS.map((p) => (
            <label key={p} className="ms-part">
              <input
                type="checkbox"
                checked={parts[p]}
                onChange={(e) => setParts({ ...parts, [p]: e.target.checked })}
              />{' '}
              {t(`common:apps.${p}`)}
            </label>
          ))}
        </div>
        <div className="ms-actions">
          <button
            className="btn btn-primary"
            disabled={busy || !server || !(clientId || builtIn) || !Object.values(parts).some(Boolean)}
            onClick={() => void signIn()}
          >
            <LogIn size={15} /> {busy ? t('microsoft.waiting') : t('microsoft.signIn')}
          </button>
          {busy && (
            <button className="btn btn-tertiary" onClick={() => void window.hubbub.microsoft.cancelSignIn()}>
              {t('common:actions.cancel')}
            </button>
          )}
        </div>
        {!(clientId || builtIn) && <p className="ms-note">{t('microsoft.needsRegistration')}</p>}
        {error && <p className="ms-note error">{error}</p>}
      </Section>

      <Section page="microsoft" id="signed-in">
        {!accounts.length && <p className="ms-note">{t('microsoft.noAccounts')}</p>}
        {accounts.map((a) => (
          <div key={a.id} className="ms-account">
            <div className="ms-account-head">
              <span className="ms-account-dot" style={{ background: a.color }} />
              <div className="ms-account-name">
                <div className="sr-title">{a.name}</div>
                <div className="sr-sub">{a.email}</div>
              </div>
              {(a.needsSignIn || a.missingScopes || a.lacksLater) && (
                <button className="btn btn-primary" disabled={busy} onClick={() => void signIn(a)}>
                  <LogIn size={15} /> {t('microsoft.signInAgain')}
                </button>
              )}
              <button
                className="icon-btn"
                title={t('microsoft.remove')}
                onClick={() => void removeMsAccount(a.id).then(busyGone)}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {a.needsSignIn && <p className="ms-note error">{t('microsoft.signedOut')}</p>}
            {a.missingScopes && !a.needsSignIn && <p className="ms-note">{t('microsoft.missingScopes')}</p>}
            {a.lacksLater && !a.missingScopes && !a.needsSignIn && (
              <p className="ms-note">{t('microsoft.lacksLater')}</p>
            )}
            <Row title={t('microsoft.showIt')}>
              <select
                className="setting-select"
                value={a.mode}
                onChange={(e) => void update(a.id, { mode: e.target.value as MsMode })}
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`microsoft.mode.${m}`)}
                  </option>
                ))}
              </select>
            </Row>
            <Row
              title={a.mode === 'hub' ? t('microsoft.keptWith') : t('microsoft.inPartsOf')}
              sub={a.mode === 'hub' ? t('microsoft.keptWithSub') : undefined}
            >
              <ServerSelect value={a.serverId} onChange={(id) => void update(a.id, { serverId: id })} />
            </Row>
            {PARTS.map((p) => (
              <Row key={p} title={t(`common:apps.${p}`)}>
                <Toggle
                  on={a.parts[p]}
                  onChange={(v) => void update(a.id, { parts: { ...a.parts, [p]: v } })}
                />
              </Row>
            ))}
            <MsDirectorySetting account={a} refused={refused === a.id} onDone={() => setRefused(null)} />
          </div>
        ))}
      </Section>
    </div>
  )
}
