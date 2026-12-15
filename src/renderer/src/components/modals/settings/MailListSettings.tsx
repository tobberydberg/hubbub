import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MailAccountInfo } from '@shared/mail'
import { ACCOUNT_NAME_MAX } from '@renderer/lib/mail-accounts'
import { useMail } from '@renderer/store/mail'
import { usePrefs } from '@renderer/store/prefs'
import { backendOf } from '@renderer/sync/mail'
import { setMailAccountName, useMailAccountNames } from '@renderer/sync/mail-accounts'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings for Mail's list: the names of your mail accounts (Mail → Account), and how the list shows mail
// (Mail → Reading): sender pictures, how unread mail shows, and conversations unfolded in the list.

/** A name for each of a server's mail accounts, shown instead of its address */
export function MailAccountNames({ accountId }: { accountId: string }) {
  const { t } = useTranslation('settings')
  const shown = useMail((s) => s.accounts[accountId]?.accounts)
  const [read, setRead] = useState<MailAccountInfo[] | null>(null)
  const names = useMailAccountNames(accountId)
  // Mail not opened yet: its accounts read for this
  useEffect(() => {
    if (shown) return
    let current = true
    void backendOf(accountId)
      .accounts()
      .then((list) => current && setRead(list))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, shown])
  const accounts = shown ?? read ?? []
  return (
    <>
      {accounts.map((a) => (
        <Row
          key={a.id}
          title={
            accounts.length > 1 ? t('mailList.name.titleFor', { address: a.email }) : t('mailList.name.title')
          }
          sub={t('mailList.name.sub')}
        >
          <NameInput
            key={names?.[a.id] ?? ''}
            initial={names?.[a.id] ?? ''}
            address={a.email}
            onSave={(name) => setMailAccountName(accountId, a.id, name)}
          />
        </Row>
      ))}
    </>
  )
}

/** Kept when Enter is pressed or the field is left */
function NameInput({
  initial,
  address,
  onSave
}: {
  initial: string
  address: string
  onSave: (name: string) => void
}) {
  const { t } = useTranslation('settings')
  const [value, setValue] = useState(initial)
  const save = (): void => {
    if (value.trim() !== initial.trim()) onSave(value)
  }
  return (
    <input
      className="input mail-account-name-input"
      value={value}
      placeholder={address}
      aria-label={t('mailList.name.titleFor', { address })}
      maxLength={ACCOUNT_NAME_MAX}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save()
        if (e.key === 'Escape' && value !== initial) {
          e.stopPropagation()
          setValue(initial)
        }
      }}
    />
  )
}

/** Mail → Reading: pictures of senders, and where they may come from; everyone else gets initials */
export function MailSenderPictures() {
  const { t } = useTranslation('settings')
  const pictures = usePrefs((s) => s.mailSenderPictures)
  const set = (patch: Partial<typeof pictures>): void =>
    usePrefs.getState().set({ mailSenderPictures: { ...pictures, ...patch } })
  return (
    <>
      <Row title={t('mailList.pictures.title')} sub={t('mailList.pictures.sub')}>
        <Toggle on={pictures.show} onChange={(v) => set({ show: v })} />
      </Row>
      {pictures.show && (
        <div className="mail-unified-roles mail-picture-sources">
          <label>
            <input
              type="checkbox"
              checked={pictures.nextcloud}
              onChange={(e) => set({ nextcloud: e.target.checked })}
            />{' '}
            {t('mailList.pictures.nextcloud')}
          </label>
          <label>
            <input
              type="checkbox"
              checked={pictures.microsoft}
              onChange={(e) => set({ microsoft: e.target.checked })}
            />{' '}
            {t('mailList.pictures.microsoft')}
          </label>
          <p className="imap-note">{t('mailList.pictures.others')}</p>
        </div>
      )}
    </>
  )
}

const UNREAD_STYLES = ['dot', 'bar', 'bold'] as const

/** Mail → Reading: how an unread message shows in the list */
export function MailUnreadStyle() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailUnreadStyle)
  return (
    <Row title={t('mailList.unread.title')} sub={t('mailList.unread.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailList.unread.title')}
        value={value}
        onChange={(e) =>
          usePrefs.getState().set({ mailUnreadStyle: e.target.value as (typeof UNREAD_STYLES)[number] })
        }
      >
        {UNREAD_STYLES.map((v) => (
          <option key={v} value={v}>
            {t(`mailList.unread.${v}`)}
          </option>
        ))}
      </select>
    </Row>
  )
}

/** Mail → Reading: a conversation opened also unfolds in the list, or shows only in the reader */
export function MailUnfold() {
  const { t } = useTranslation('settings')
  const on = usePrefs((s) => s.mailUnfold)
  return (
    <Row title={t('mailList.unfold.title')} sub={t('mailList.unfold.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailList.unfold.title')}
        value={on ? 'list' : 'reader'}
        onChange={(e) => usePrefs.getState().set({ mailUnfold: e.target.value === 'list' })}
      >
        <option value="list">{t('mailList.unfold.list')}</option>
        <option value="reader">{t('mailList.unfold.reader')}</option>
      </select>
    </Row>
  )
}

const PREVIEWS = ['off', 'one', 'two'] as const

/** Mail → Reading: the first words of each message under its subject: none, one line or two */
export function MailPreviewLines() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailPreview)
  return (
    <Row title={t('mailList.preview.title')} sub={t('mailList.preview.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailList.preview.title')}
        value={value}
        onChange={(e) =>
          usePrefs.getState().set({ mailPreview: e.target.value as (typeof PREVIEWS)[number] })
        }
      >
        {PREVIEWS.map((v) => (
          <option key={v} value={v}>
            {t(`mailList.preview.${v}`)}
          </option>
        ))}
      </select>
    </Row>
  )
}

const LABELS_AT = ['subject', 'row', 'off'] as const

/** Mail → Reading: labels in the list after the subject, on a row of their own, or not at all */
export function MailLabelsInList() {
  const { t } = useTranslation('settings')
  const value = usePrefs((s) => s.mailLabelsInList)
  return (
    <Row title={t('mailList.labelsAt.title')} sub={t('mailList.labelsAt.sub')}>
      <select
        className="setting-select"
        aria-label={t('mailList.labelsAt.title')}
        value={value}
        onChange={(e) =>
          usePrefs.getState().set({ mailLabelsInList: e.target.value as (typeof LABELS_AT)[number] })
        }
      >
        {LABELS_AT.map((v) => (
          <option key={v} value={v}>
            {t(`mailList.labelsAt.${v}`)}
          </option>
        ))}
      </select>
    </Row>
  )
}
