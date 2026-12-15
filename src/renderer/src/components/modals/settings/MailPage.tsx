import { Trans, useTranslation } from 'react-i18next'
import { featureName, isOn } from '@renderer/lib/features'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { setSuggestionsOn } from '@renderer/sync/contact-suggestions'
import { Toggle } from '../../common/Modal'
import { MailFilters } from '../MailFilters'
import { MailKeys } from '../MailKeys'
import {
  InvitationTrashRow,
  MailLargeFiles,
  MailReading,
  MailUnifiedFolders,
  MailWriting
} from '../MailPreferences'
import { OfflineMailSettings } from '../OfflineMailSettings'
import { MailAccounts } from './MailAccountSettings'
import { MailBlocked } from './MailBlocked'
import { MailAccountList } from './MailAccountList'
import {
  MailLabelsInList,
  MailPreviewLines,
  MailReaderPlace,
  MailSenderPictures,
  MailUnfold,
  MailUnreadStyle
} from './MailListSettings'
import { MailInvitations } from './MailInvitations'
import { MailLabels } from './MailLabelsSettings'
import { MailSignatures } from './MailSignatures'
import { GoTo, Row, Section, useSectionShown } from './ui'

// Settings → Mail: the mail account Hubbub uses for each server, how Mail reads and writes, and what Hubbub
// does with your mail besides: invitations, rules, suggested contacts. With Mail off in Features only what
// works without it shows (the account, and invitations, rules and suggested contacts, which read it).
// Split into sub-pages (see lib/settings-index.ts): each shows only its own sections.

export function MailPage() {
  const { t } = useTranslation(['settings', 'common'])
  const mailOn = usePrefs((s) => isOn(s.features, 'mail'))
  const contactsOn = usePrefs((s) => isOn(s.features, 'contacts'))
  // Said once, above the account
  const accountShown = useSectionShown('account')
  return (
    <>
      {!mailOn && accountShown && (
        <p className="settings-intro">
          <Trans
            t={t}
            i18nKey="mail.intro.mailOff"
            components={{
              go: (
                <GoTo page="features" title={featureName('mail')}>
                  {null}
                </GoTo>
              )
            }}
          />
        </p>
      )}
      {mailOn && (
        <Section page="mail" id="mail-accounts" intro={t('mailAccounts.intro')}>
          <MailAccountList />
        </Section>
      )}
      <Section page="mail" id="account" intro={t('accounts.mail.intro')}>
        <MailAccounts />
      </Section>
      {mailOn && (
        <>
          <Section page="mail" id="reading">
            <MailReaderPlace />
            <MailReading />
            <MailUnifiedFolders />
            <MailUnreadStyle />
            <MailUnfold />
            <MailPreviewLines />
            <MailLabelsInList />
            <MailSenderPictures />
          </Section>
          <Section page="mail" id="writing">
            <MailWriting />
          </Section>
          <Section page="mail" id="signatures" intro={t('mailRead.signatures.intro')}>
            <MailSignatures />
          </Section>
          <Section page="mail" id="labels" intro={t('mailLabels.intro')}>
            <MailLabels />
          </Section>
          <Section page="mail" id="large-files">
            <MailLargeFiles />
          </Section>
        </>
      )}
      <Section page="mail" id="invitations">
        <MailInvitations />
        {mailOn && <InvitationTrashRow />}
      </Section>
      <Section page="mail" id="rules" intro={t('mail.rulesIntro')}>
        <MailRules />
      </Section>
      {mailOn && (
        <Section page="mail" id="blocked" intro={t('mailBlock.intro')}>
          <MailBlocked />
        </Section>
      )}
      {contactsOn && (
        <Section page="mail" id="suggestions">
          <Suggestions />
        </Section>
      )}
      {mailOn && (
        <>
          <Section page="mail" id="offline" beta>
            <OfflineMailSettings />
          </Section>
          <Section page="mail" id="security">
            <MailKeys />
          </Section>
        </>
      )}
    </>
  )
}

function MailRules() {
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const sources = usePrefs((s) => s.mailInvitationSource)
  return (
    <>
      {order.map((id) => (
        <MailFilters
          key={id}
          accountId={id}
          source={sources[id] ?? 'nextcloud'}
          label={order.length > 1 ? accounts[id]?.info.label : undefined}
        />
      ))}
    </>
  )
}

function Suggestions() {
  const { t } = useTranslation(['settings', 'common'])
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const suggestions = usePrefs((s) => s.contactSuggestions)
  return (
    <>
      {order.map((id) => (
        <Row
          key={id}
          title={
            order.length > 1
              ? t('mail.titleOnServer', {
                  title: t('mail.suggestions.title'),
                  server: accounts[id]?.info.label
                })
              : t('mail.suggestions.title')
          }
          sub={t('mail.suggestions.sub')}
        >
          <Toggle on={!!suggestions[id]} onChange={(v) => setSuggestionsOn(id, v)} />
        </Row>
      ))}
    </>
  )
}
