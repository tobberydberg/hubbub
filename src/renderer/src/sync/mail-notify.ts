import type { MailFolder, MailSummary } from '@shared/mail'
import { t } from '@renderer/i18n'
import { shortName } from '@renderer/lib/mail-compose'
import { mailKey } from '@renderer/lib/mail-threads'
import { notifyChoice, worthTelling } from '@renderer/lib/mail-notify'
import { setApp } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { desktopNotify, kindLabel } from './desktop-notify'
import { focusAllows } from './focus'
import {
  archive,
  listRows,
  openConversation,
  openPlace,
  ownAddresses,
  reply,
  setSeen,
  showMail
} from './mail'
import { isVip } from './vip'

// Telling about new mail in an inbox (sync/mail.ts finds it): a desktop notification for each message, or
// one for several at once; focus time holds back all but VIPs' mail. A notification for one message has
// buttons where the system shows them: Mark read, Archive and Reply (which opens Hubbub's composer).

/** The buttons on a new mail's notification, in their order */
const ACTIONS = ['markRead', 'archive', 'reply'] as const

/** Tells about mail that arrived in a mail account's inbox */
export function tellNewMail(
  accountId: string,
  account: string,
  inbox: MailFolder,
  arrived: MailSummary[]
): void {
  const prefs = usePrefs.getState()
  if (!arrived.length || !prefs.mailNotify || !prefs.notificationsEnabled) return
  // As chosen for the mail account: all of it, only VIPs and replies to you, or none
  const choice = notifyChoice(prefs.mailNotifyAccounts, accountId, account)
  const own = ownAddresses(accountId)
  const told = arrived.filter((x) =>
    worthTelling(x, choice, { own, vip: (email) => isVip(accountId, { email }) })
  )
  if (!told.length) return
  const seenKey = `${accountId}/${account}`
  const open = (x?: MailSummary) => () => {
    void window.hubbub.app.focusWindow()
    setApp((s) => void (s.activeAccountId = accountId))
    showMail(accountId)
    void openPlace(accountId, { kind: 'folder', account, folder: inbox.id }).then(() => {
      const row = x && listRows(accountId).find((c) => c.messages.some((y) => mailKey(y) === mailKey(x)))
      if (row) openConversation(accountId, row)
    })
  }
  // Focus time: mail from VIPs gets through, the rest is kept for the Focus chip's list and summed up
  // afterwards
  const news = told.filter((x) =>
    focusAllows({
      accountId,
      kind: 'mail',
      email: x.from[0]?.email,
      held: {
        key: `${seenKey}/${mailKey(x)}`,
        title: shortName(x.from[0]) || x.from[0]?.email || t('notices:mail.newMail'),
        text: x.subject || t('notices:mail.noSubject'),
        at: x.date,
        open: open(x)
      }
    })
  )
  if (!news.length) return
  if (news.length > 3) {
    // Several at once: summed up in one
    const names = [...new Set(news.map((x) => shortName(x.from[0])).filter(Boolean))]
    void desktopNotify(
      {
        title: t('notices:mail.newMessages', { count: news.length }),
        kind: kindLabel('mail'),
        silent: !prefs.notifySound,
        body: t('notices:notify.mailFrom', {
          names:
            names.length > 3
              ? t('notices:notify.andMore', {
                  names: names.slice(0, 3).join(', '),
                  count: names.length - 3
                })
              : names.join(', ')
        }),
        tag: `mail-${accountId}`
      },
      open()
    )
    return
  }
  for (const x of news)
    void desktopNotify(
      {
        title: shortName(x.from[0]) || t('notices:mail.newMail'),
        kind: kindLabel('mail'),
        silent: !prefs.notifySound,
        body: x.subject || t('notices:mail.noSubject'),
        actions: ACTIONS.map((a) => t(`notices:notify.mailActions.${a}`))
      },
      open(x),
      (index) => void act(accountId, x, ACTIONS[index])
    )
}

/** A button on a new mail's notification */
async function act(
  accountId: string,
  m: MailSummary,
  action: (typeof ACTIONS)[number] | undefined
): Promise<void> {
  window.hubbub.diagnostics.log('info', `New mail notification: ${action ?? 'unknown'} chosen`)
  if (action === 'markRead') return setSeen(accountId, [m], true)
  if (action === 'archive') return archive(accountId, [m])
  if (action === 'reply') {
    void window.hubbub.app.focusWindow()
    setApp((s) => void (s.activeAccountId = accountId))
    showMail(accountId)
    await reply(accountId, m, 'reply')
  }
}
