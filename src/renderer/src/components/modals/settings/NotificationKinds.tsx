import { useTranslation } from 'react-i18next'
import { isOn, type FeatureId } from '@renderer/lib/features'
import type { NotifyKind, NotifyPref } from '@renderer/lib/notify-kinds'
import type { SettingsKey } from '@renderer/lib/settings-index'
import { usePrefs } from '@renderer/store/prefs'
import { Toggle } from '../../common/Modal'
import { EventReminderStyle } from './EventReminderStyle'
import { IncomingCallStyle } from './IncomingCallStyle'
import { MailNotifyAccounts } from './MailNotifyAccounts'
import { Row } from './ui'

// Settings → Notifications → What you're notified about: each kind of notification on or off (see
// lib/notify-kinds.ts). Each conversation's own notification level, focus time and VIPs still decide on
// top of these.

interface KindRow {
  id: NotifyKind
  pref: NotifyPref
  /** Only offered while this part of Hubbub is on */
  feature?: FeatureId
  title: SettingsKey
  sub: SettingsKey
}

/** In the order they're listed; the kinds that were there before kept their preferences */
const KINDS: KindRow[] = [
  { id: 'chat', pref: 'notifyChat', title: 'notify.kinds.chat.title', sub: 'notify.kinds.chat.sub' },
  { id: 'calls', pref: 'ringForCalls', title: 'notify.kinds.calls.title', sub: 'notify.kinds.calls.sub' },
  {
    id: 'mail',
    pref: 'mailNotify',
    feature: 'mail',
    title: 'notify.kinds.mail.title',
    sub: 'notify.kinds.mail.sub'
  },
  {
    id: 'events',
    pref: 'eventReminders',
    title: 'notify.kinds.events.title',
    sub: 'notify.kinds.events.sub'
  },
  {
    id: 'invitations',
    pref: 'notifyInvitations',
    feature: 'mail',
    title: 'notify.kinds.invitations.title',
    sub: 'notify.kinds.invitations.sub'
  },
  {
    id: 'messageReminders',
    pref: 'notifyMessageReminders',
    title: 'notify.kinds.messageReminders.title',
    sub: 'notify.kinds.messageReminders.sub'
  },
  {
    id: 'recordings',
    pref: 'notifyRecordings',
    title: 'notify.kinds.recordings.title',
    sub: 'notify.kinds.recordings.sub'
  },
  { id: 'deck', pref: 'notifyDeck', title: 'notify.kinds.deck.title', sub: 'notify.kinds.deck.sub' },
  { id: 'shares', pref: 'notifyShares', title: 'notify.kinds.shares.title', sub: 'notify.kinds.shares.sub' },
  {
    id: 'mentions',
    pref: 'notifyMentions',
    title: 'notify.kinds.mentions.title',
    sub: 'notify.kinds.mentions.sub'
  },
  {
    id: 'nextcloud',
    pref: 'notifyNextcloud',
    title: 'notify.kinds.nextcloud.title',
    sub: 'notify.kinds.nextcloud.sub'
  }
]

export function NotificationKinds() {
  const { t } = useTranslation('settings')
  const prefs = usePrefs()
  return (
    <>
      {!prefs.notificationsEnabled && <p className="help notify-kinds-off">{t('notify.kindsOff')}</p>}
      {KINDS.filter((k) => !k.feature || isOn(prefs.features, k.feature)).map((k) => (
        <div key={k.id}>
          <Row title={t(k.title)} sub={t(k.sub)}>
            <Toggle on={prefs[k.pref]} onChange={(v) => prefs.set({ [k.pref]: v })} />
          </Row>
          {k.id === 'calls' && <IncomingCallStyle />}
          {k.id === 'events' && <EventReminderStyle />}
          {k.id === 'mail' && <MailNotifyAccounts />}
        </div>
      ))}
    </>
  )
}
