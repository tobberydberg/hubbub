import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import {
  dateOf,
  linkAccount,
  linkServer,
  linkTarget,
  sameEventPath,
  type LinkTarget
} from '@renderer/lib/deep-link'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { RoomType } from '@shared/talk-types'
import { jumpToMessage, openDirectMessage, openRoom, selectAccount } from './actions'
import { findEvent, openEvent, showCalendar } from './calendar'
import { calendarOn } from './calendar-access'
import { reopenByLink } from './visited'
import { openMailto } from './mail'
import { isMailtoLink } from '@shared/deep-link'
import { serverHasTalk } from '@renderer/lib/server-parts'

// Opening Hubbub links (hubbub://server/…) from other apps. Any app or web page can open one, so a link
// only ever shows something: anything more (joining a conversation, starting one) is asked first, and
// nothing is ever sent, deleted or called.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Opens the links waiting in the main process, now and whenever more come */
export function startDeepLinks(): void {
  const take = (): void => {
    void window.hubbub.app.takeDeepLinks().then((links) => {
      for (const link of links) void openDeepLink(link)
    })
  }
  window.hubbub.app.onDeepLink(take)
  take()
}

/** Resolves when `ready` holds, or with false after `ms` */
function whenReady<S>(
  store: { getState: () => S; subscribe: (f: () => void) => () => void },
  ready: (s: S) => boolean,
  ms: number
): Promise<boolean> {
  if (ready(store.getState())) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (ok: boolean): void => {
      clearTimeout(timer)
      off()
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), ms)
    const off = store.subscribe(() => {
      if (ready(store.getState())) done(true)
    })
  })
}

/** Asks before doing something a link asks for; not over a dialog that is open, which may hold work */
function confirm(title: string, body: string, confirmLabel: string, onConfirm: () => void): void {
  if (useApp.getState().modal) {
    showToast(t('notices:deepLink.closeDialog'), 'error')
    return
  }
  setApp({ modal: { type: 'confirm', title, body, confirmLabel, onConfirm } })
}

export async function openDeepLink(link: string): Promise<void> {
  if (isMailtoLink(link)) return openMailto(link)
  const s = useApp.getState()
  const accounts = s.accountOrder.flatMap((id) => {
    const a = s.accounts[id]
    return a ? [{ id, serverUrl: a.info.serverUrl }] : []
  })
  const match = linkAccount(link, accounts)
  if (!match) {
    const server = linkServer(link)
    if (!server) return
    showToast(t('notices:deepLink.unknownServer', { host: new URL(server).host }), 'error', {
      label: t('notices:deepLink.addServer'),
      run: () => setApp({ modal: { type: 'add-server', serverUrl: server } })
    })
    return
  }
  const { accountId, webUrl } = match
  const account = s.accounts[accountId]
  const target = linkTarget(webUrl, account.info.serverUrl)
  if (!target) {
    showToast(t('notices:deepLink.unsupported'), 'error')
    return
  }
  // A link that starts Hubbub comes before the conversations have loaded
  const loaded = await whenReady(useApp, (st) => !!st.accounts[accountId]?.roomsLoaded, 30_000)
  if (!useApp.getState().accounts[accountId]) return
  if (!loaded) {
    showToast(
      t('notices:deepLink.unreachable', { name: account.info.label || new URL(webUrl).host }),
      'error'
    )
    return
  }
  try {
    await openTarget(accountId, target, webUrl)
  } catch (err) {
    showToast(t('notices:deepLink.openFailed', { error: errorText(err) }), 'error')
  }
}

async function openTarget(accountId: string, target: LinkTarget, webUrl: string): Promise<void> {
  const a = useApp.getState().accounts[accountId]
  // A server without Talk has no conversations: the link says so, and a person's opens what's there of them
  if (!serverHasTalk(a) && (target.kind === 'conversation' || target.kind === 'person')) {
    selectAccount(accountId)
    if (target.kind === 'person' && target.userId !== a.user?.id)
      setApp({ rhs: { type: 'person', accountId, userId: target.userId, name: target.userId } })
    else showToast(t('notices:noTalk.linkWithoutTalk', { server: a.info.label }))
    return
  }
  switch (target.kind) {
    case 'server':
      selectAccount(accountId)
      return
    case 'conversation': {
      const { token, messageId } = target
      if (a.rooms[token]) {
        if (messageId) await jumpToMessage(accountId, token, messageId)
        else openRoom(accountId, token)
        return
      }
      selectAccount(accountId)
      confirm(
        t('notices:deepLink.joinTitle'),
        t('notices:deepLink.joinBody'),
        t('notices:deepLink.join'),
        () =>
          void reopenByLink(accountId, token).then((ok) => {
            if (ok && messageId) void jumpToMessage(accountId, token, messageId)
          })
      )
      return
    }
    case 'person': {
      const { userId } = target
      selectAccount(accountId)
      if (userId === a.user?.id) return
      const existing = Object.values(a.rooms).find((r) => r.type === RoomType.OneToOne && r.name === userId)
      if (existing) {
        openRoom(accountId, existing.token)
        return
      }
      const found = (await talk(accountId).autocompleteUsers(userId, 20)).find(
        (u) => u.source === 'users' && u.id === userId
      )
      if (!found) {
        showToast(
          a.info.label
            ? t('notices:deepLink.noSuchUserOn', { user: userId, server: a.info.label })
            : t('notices:deepLink.noSuchUser', { user: userId }),
          'error'
        )
        return
      }
      const name = found.label || userId
      confirm(
        t('notices:deepLink.messageTitle', { name }),
        t('notices:deepLink.messageBody', { name }),
        t('notices:deepLink.startConversation'),
        () =>
          void openDirectMessage(accountId, userId).catch((err) =>
            showToast(t('notices:deepLink.startFailed', { error: errorText(err) }), 'error')
          )
      )
      return
    }
    case 'file':
      selectAccount(accountId)
      await window.hubbub.app.openNextcloud(accountId, webUrl)
      return
    case 'calendar':
      return openCalendar(accountId, target, webUrl)
  }
}

/** Shows the calendar on a day, with an event open when the target names one */
export async function openCalendar(
  accountId: string,
  target: Extract<LinkTarget, { kind: 'calendar' }>,
  webUrl: string
): Promise<void> {
  const inNextcloud = {
    label: t('notices:deepLink.openInNextcloud'),
    run: () => void window.hubbub.app.openNextcloud(accountId, webUrl)
  }
  if (!calendarOn(accountId)) {
    selectAccount(accountId)
    showToast(t('notices:deepLink.calendarOff'), 'info', inNextcloud)
    return
  }
  if (target.date) useCalendar.setState({ date: dateOf(target.date) })
  showCalendar(accountId, true)
  const { href, occurrence } = target
  if (!href) return
  const matches = (): string | undefined => {
    const set = useCalendar.getState().accounts[accountId]?.view
    const events = Object.values(set?.byCalendar ?? {})
      .flat()
      .filter((e) => sameEventPath(e.href, href))
    return (events.find((e) => occurrence === undefined || e.start === occurrence) ?? events[0])?.id
  }
  // The day's events load after the calendar shows
  await whenReady(
    useCalendar,
    () => !!matches() || useCalendar.getState().accounts[accountId]?.loading === false,
    15_000
  )
  const id = matches()
  const event = id ? findEvent(accountId, id) : undefined
  if (event) openEvent(accountId, event)
  else showToast(t('notices:deepLink.eventNotThere'), 'info', inNextcloud)
}
