import { useEffect, useState } from 'react'
import { nextcloud } from '@renderer/api/nextcloud'
import { setMissingApps } from '@renderer/api/talk'
import { isOn, shownFromAnswer, type FeatureId, type ServerAnswer } from '@renderer/lib/features'
import { addedFor } from '@renderer/lib/mail-added'
import { modeOrder, type ModeId } from '@renderer/lib/rail'
import {
  firstView,
  needsTalk,
  serverHasTalk,
  serverHasUserStatus,
  viewNeedsTalk
} from '@renderer/lib/server-parts'
import { setApp, useApp, type AccountState, type AccountView } from '@renderer/store/app'
import { usePrefs, type PrefsState } from '@renderer/store/prefs'
import { aiTaskTypes } from './ai'
import { toolTypes } from '@renderer/lib/ai-tasks'
import { mailInvitationState, sourceOf } from './mail-invitations'
import { cacheGet } from './offline'
import { msAccountsOf } from './microsoft'
import { calendarOn } from './calendar-access'

// Whether a part of Hubbub shows: it's switched on in Settings → Features, and the server has what it
// needs (the chat, calls and threads need Talk, Notes the Notes app, Deck the Deck app, Whiteboard the
// Whiteboard app, the Assistant an AI provider).

/** Whether the server has Talk (see serverHasTalk); unknown servers haven't */
export const hasTalk = (accountId: string | undefined): boolean =>
  !!accountId && serverHasTalk(useApp.getState().accounts[accountId])

export const useHasTalk = (accountId: string | undefined): boolean =>
  useApp((s) => !!accountId && serverHasTalk(s.accounts[accountId]))

/** Whether any server has Talk: what's Talk's alone (calling, the conversation search) shows only then */
export const anyHasTalk = (): boolean => Object.values(useApp.getState().accounts).some(serverHasTalk)

export const useAnyHasTalk = (): boolean => useApp((s) => Object.values(s.accounts).some(serverHasTalk))

/** Whether a part is switched on (for all servers) */
export const featureOn = (id: FeatureId): boolean => isOn(usePrefs.getState().features, id)

export const useFeatureOn = (id: FeatureId): boolean => usePrefs((s) => isOn(s.features, id))

/** Whether the server has Nextcloud Notes with the API Hubbub uses (1.x) */
export const hasNotes = (accountId: string): boolean =>
  !!useApp.getState().accounts[accountId]?.caps?.notes?.api_version?.some((v) => v.startsWith('1.'))

const whiteboards = new Map<string, Promise<boolean>>()

/** Whether the server has the Whiteboard app: it offers new whiteboards among the Files app's new files */
export function hasWhiteboard(accountId: string): Promise<boolean> {
  let has = whiteboards.get(accountId)
  if (!has) {
    has = nextcloud(accountId)
      .fileCreators()
      .then((list) => list.some((c) => c.app === 'whiteboard'))
      .catch(() => {
        whiteboards.delete(accountId)
        return false
      })
    whiteboards.set(accountId, has)
  }
  return has
}

const mails = new Map<string, Promise<boolean>>()

/**
 * Whether the server has mail Hubbub can show: a mail server set up in Settings → Mail, or Nextcloud
 * Mail with an account (asked again when the choice changes), or a Microsoft account's mail, or a mail
 * account added in Hubbub that shows with it
 */
export function hasMail(accountId: string, again = false): Promise<boolean> {
  // A Microsoft account's mail kept with the server
  if (msAccountsOf(accountId, 'mail').length) return Promise.resolve(true)
  if (addedFor(usePrefs.getState().mailAdded, accountId).length) return Promise.resolve(true)
  const source = sourceOf(accountId)
  const key = `${accountId}/${source}`
  let has = again ? undefined : mails.get(key)
  if (!has) {
    has = (
      source === 'imap'
        ? window.hubbub.imap.get(accountId).then((c) => !!c)
        : mailInvitationState(accountId).then(async (s) => {
            if (s.available || !s.unreachable) return s.available
            // Offline: Mail shows when it's kept on this computer (asked again next time)
            mails.delete(key)
            return !!(await cacheGet<unknown[]>(accountId, 'mail-state', 'nextcloud/accounts'))?.length
          })
    ).catch(() => {
      mails.delete(key)
      return false
    })
    mails.set(key, has)
  }
  return has
}

/** Whether the server can do it, as far as known yet (the checks that ask the server start false) */
function useServerHas(accountId: string | undefined, id: FeatureId): boolean {
  const notes = useApp((s) => (accountId ? !!s.accounts[accountId]?.caps?.notes?.api_version : false))
  const deck = useApp((s) =>
    accountId ? !!s.accounts[accountId]?.caps?.deck?.apiVersions?.includes('1.0') : false
  )
  const talk = useHasTalk(accountId)
  const [asked, setAsked] = useState<ServerAnswer | null>(null)
  const mailSource = usePrefs((s) => (accountId ? (s.mailInvitationSource[accountId] ?? 'nextcloud') : ''))
  // Mail accounts added in Hubbub show with it too
  const added = usePrefs((s) => (accountId ? addedFor(s.mailAdded, accountId).length : 0))
  const key = `${accountId}/${id}/${id === 'mail' ? `${mailSource}+${added}` : ''}`
  useEffect(() => {
    if (!accountId || (id !== 'whiteboard' && id !== 'assistant' && id !== 'mail')) return
    let current = true
    const check =
      id === 'whiteboard'
        ? hasWhiteboard(accountId)
        : id === 'mail'
          ? hasMail(accountId)
          : aiTaskTypes(accountId).then((t) => toolTypes(t).length > 0)
    void check.then((has) => current && setAsked({ key, has }))
    return () => {
      current = false
    }
  }, [accountId, id, key, mailSource])
  if (!accountId) return false
  if (needsTalk(id)) return talk
  if (id === 'notes') return notes && hasNotes(accountId)
  if (id === 'deck') return deck
  if (id === 'mail') return shownFromAnswer(asked, key)
  if (id === 'whiteboard' || id === 'assistant') return asked?.key === key && asked.has
  return true
}

/** Whether a part shows for this server: switched on, and the server has what it needs */
export function useFeature(accountId: string | undefined, id: FeatureId): boolean {
  const on = useFeatureOn(id)
  const has = useServerHas(accountId, id)
  return on && has
}

const VIEW_FEATURE: Partial<Record<AccountView, FeatureId>> = {
  today: 'today',
  threads: 'threads',
  activity: 'activity',
  followup: 'followup',
  calendar: 'calendar',
  assistant: 'assistant',
  files: 'files',
  contacts: 'contacts',
  notes: 'notes',
  tasks: 'tasks',
  deck: 'deck',
  whiteboard: 'whiteboard',
  calls: 'calls',
  mail: 'mail'
}

/** Whether a button of the left bar shows for a server, as far as known without asking it */
function modeShows(a: AccountState, mode: ModeId): boolean {
  const id = a.info.id
  const on = (f: FeatureId): boolean => featureOn(f)
  switch (mode) {
    case 'calendar':
      return calendarOn(id)
    case 'notes':
      return on('notes') && hasNotes(id)
    case 'deck':
      return on('deck') && !!a.caps?.deck?.apiVersions?.includes('1.0')
    case 'contacts':
    case 'files':
    case 'tasks':
      return on(mode)
    default:
      // Mail and the Assistant are known only once the server is asked (they show in the bar then)
      return false
  }
}

/** What the server opens on: its conversations, or without Talk the first of its parts (see firstView) */
export function firstViewOf(a: AccountState): AccountView | null {
  const prefs = usePrefs.getState()
  return firstView({
    talk: serverHasTalk(a),
    features: prefs.features,
    order: modeOrder(prefs.railOrder),
    shows: (mode) => modeShows(a, mode)
  })
}

/**
 * A server without Talk doesn't show the chat, calls or threads: when one of those would show (it just
 * connected, Talk was removed, a link or a key asked for it) it opens on its first part instead. Talk's
 * and User status's APIs aren't asked of a server that doesn't have them.
 */
export function startTalkWatch(): void {
  const told: Record<string, string> = {}
  const check = (): void => {
    const s = useApp.getState()
    const move: [string, AccountView][] = []
    for (const [id, a] of Object.entries(s.accounts)) {
      const talk = serverHasTalk(a)
      const userStatus = serverHasUserStatus(a)
      const sig = `${talk}/${userStatus}`
      if (told[id] !== sig) {
        told[id] = sig
        setMissingApps(id, { talk, userStatus })
      }
      if (talk || !viewNeedsTalk(a.view)) continue
      const view = firstViewOf(a)
      if (view && view !== a.view) move.push([id, view])
    }
    if (move.length)
      setApp((st) => {
        for (const [id, view] of move) {
          const a = st.accounts[id]
          if (a) a.view = view
        }
      })
  }
  useApp.subscribe(check)
  usePrefs.subscribe(check)
  check()
}

/** A view switched off while it shows goes back to the chat */
export function startFeatureWatch(): void {
  let last: PrefsState['features'] | null = null
  usePrefs.subscribe((p) => {
    if (p.features === last) return
    last = p.features
    setApp((s) => {
      for (const a of Object.values(s.accounts)) {
        const feature = VIEW_FEATURE[a.view]
        if (feature && !isOn(p.features, feature)) a.view = 'room'
      }
    })
  })
}
