import { isOn } from '@renderer/lib/features'
import { useApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { setSuggestionsOn } from '@renderer/sync/contact-suggestions'
import { Toggle } from '../../common/Modal'
import { MailFilters } from '../MailFilters'
import { MailKeys } from '../MailKeys'
import { InvitationTrashRow, MailLargeFiles, MailReading, MailWriting } from '../MailPreferences'
import { OfflineMailSettings } from '../OfflineMailSettings'
import { MailInvitations } from './MailInvitations'
import { GoTo, Row, Section } from './ui'

// Settings → Mail: how Mail reads and writes, and what Hubbub does with your mail besides: invitations,
// rules, suggested contacts. The mail accounts themselves are in Accounts. With Mail off in Features only
// what works without it shows (invitations, rules and suggested contacts read the mail account all the same).

export function MailPage() {
  const mailOn = usePrefs((s) => isOn(s.features, 'mail'))
  const contactsOn = usePrefs((s) => isOn(s.features, 'contacts'))
  return (
    <>
      <p className="settings-intro">
        Your mail accounts (Nextcloud Mail, or your own mail server) are set up in{' '}
        <GoTo page="accounts" section="mail-accounts">
          Accounts
        </GoTo>
        ; what you set here is for all of them.
        {!mailOn && (
          <>
            {' '}
            Mail itself is off in{' '}
            <GoTo page="features" title="Mail">
              Features
            </GoTo>
            , so only what works without it shows.
          </>
        )}
      </p>
      {mailOn && (
        <>
          <Section page="mail" id="reading">
            <MailReading />
          </Section>
          <Section page="mail" id="writing">
            <MailWriting />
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
      <Section
        page="mail"
        id="rules"
        intro="Sort mail on the mail server as it arrives (Sieve): move, copy, mark, star or tag it, forward it, reply automatically, or delete it, by who sent it, who it’s to, the subject, a mailing list, any header, its text or size."
      >
        <MailRules />
      </Section>
      {contactsOn && (
        <Section page="mail" id="suggestions">
          <Suggestions />
        </Section>
      )}
      {mailOn && (
        <>
          <Section page="mail" id="offline">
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
  const order = useApp((s) => s.accountOrder)
  const accounts = useApp((s) => s.accounts)
  const suggestions = usePrefs((s) => s.contactSuggestions)
  return (
    <>
      {order.map((id) => (
        <Row
          key={id}
          title={`Suggested contacts from mail${order.length > 1 ? ` · ${accounts[id]?.info.label}` : ''}`}
          sub="In Contacts: people who send you mail and aren’t in your contacts, the most mails first. Only who sent each mail is read, on this computer."
        >
          <Toggle on={!!suggestions[id]} onChange={(v) => setSuggestionsOn(id, v)} />
        </Row>
      ))}
    </>
  )
}
