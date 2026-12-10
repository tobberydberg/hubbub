// What Hubbub tells you about with a desktop notification, kind by kind (Settings → Notifications → What
// you're notified about, components/modals/settings/NotificationKinds.tsx), each with its own preference. The kinds that were there before kept their
// preferences (ringForCalls, mailNotify, eventReminders), so nobody's choice changed; the kinds that
// are new have their own, on where Hubbub already told you in another way, off for what it never did.
// Every notification says which kind it is (kindLabel): the subtitle on macOS, before the title elsewhere.

export type NotifyKind =
  | 'chat'
  | 'calls'
  | 'mail'
  | 'events'
  | 'invitations'
  | 'messageReminders'
  | 'recordings'
  | 'deck'
  | 'shares'
  | 'mentions'
  | 'nextcloud'

/** The preference that turns a kind on or off */
export type NotifyPref =
  | 'notifyChat'
  | 'ringForCalls'
  | 'mailNotify'
  | 'eventReminders'
  | 'notifyInvitations'
  | 'notifyMessageReminders'
  | 'notifyRecordings'
  | 'notifyDeck'
  | 'notifyShares'
  | 'notifyMentions'
  | 'notifyNextcloud'

/** The defaults of the new kinds' preferences */
export const NOTIFY_DEFAULTS = {
  notifyChat: true,
  notifyInvitations: true,
  notifyMessageReminders: true,
  notifyRecordings: true,
  notifyDeck: false,
  notifyShares: false,
  notifyMentions: false,
  notifyNextcloud: false
} as const

/**
 * The kind of a Nextcloud notification that Hubbub shows as one of the server's own (the bell's list):
 * Talk's are told by the conversations, calendar reminders by the Reminders window, so they are none
 */
export function serverKindOf(
  app: string
): Extract<NotifyKind, 'deck' | 'shares' | 'mentions' | 'nextcloud'> | null {
  switch (app) {
    case 'spreed':
    case 'dav':
      return null
    case 'deck':
      return 'deck'
    case 'files_sharing':
    case 'federatedfilesharing':
      return 'shares'
    case 'comments':
    case 'text':
      return 'mentions'
    default:
      return 'nextcloud'
  }
}

/** The label a notification of a kind carries (a key of notices.json, under notify.kind) */
export type KindLabel =
  | 'event'
  | 'message'
  | 'mention'
  | 'call'
  | 'mail'
  | 'invitation'
  | 'reminder'
  | 'recording'
  | 'deck'
  | 'share'
  | 'nextcloud'
  | 'focus'
  | 'account'

/** A Nextcloud notification's label, by its kind */
export const SERVER_LABEL: Record<'deck' | 'shares' | 'mentions' | 'nextcloud', KindLabel> = {
  deck: 'deck',
  shares: 'share',
  mentions: 'mention',
  nextcloud: 'nextcloud'
}
