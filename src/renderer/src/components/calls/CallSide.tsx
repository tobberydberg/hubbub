import { useEffect, useMemo, useState } from 'react'
import { notInThread, useOutboxEntries } from '../channel/OutboxPost'
import { BellRing, Check, ChevronDown, ChevronRight, Hand, MicOff, UserPlus, Video, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Participant } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import { muteParticipant } from '@renderer/calls/call'
import { inviteMode, ring } from '@renderer/calls/invite'
import { answerLabel, invitedNotHere, meetingEvent } from '@renderer/lib/invited'
import { isCollapsedReply } from '@renderer/lib/messages'
import { chatKey, emptyChat, hasFeature, showToast, useApp } from '@renderer/store/app'
import { updateCall, type ActiveCall } from '@renderer/store/call'
import { eventsOf, useCalendar } from '@renderer/store/calendar'
import { usePrefs } from '@renderer/store/prefs'
import { loadOlder } from '@renderer/sync/chat'
import { cachedPeople, loadDirectory } from '@renderer/sync/people'
import { Avatar } from '../common/Avatar'
import { Composer } from '../channel/Composer'
import { MessageList } from '../channel/MessageList'
import { AskToModerate } from './ModeratorRequests'
import { useParticipantMenu } from './ParticipantMenu'

// The call view's side panel: who is in the call (hands raised first) and who was invited but isn't,
// or the conversation's chat, so neither means leaving the call view.

export interface SidePerson {
  id: string
  self?: boolean
  name: string
  userId?: string
  muted: boolean
  videoOn: boolean
  speaking: boolean
  handRaised: boolean
  handRaisedAt?: number
}

export function CallSide({ call, people }: { call: ActiveCall; people: SidePerson[] }) {
  const { t } = useTranslation(['calls', 'common'])
  const close = (): void => updateCall((c) => void (c.side = null))
  return (
    <aside className="cv-side">
      <div className="cv-side-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={call.side === 'people'}
          className={call.side === 'people' ? 'active' : ''}
          onClick={() => updateCall((c) => void (c.side = 'people'))}
        >
          {t('side.people', { n: people.length })}
        </button>
        <button
          role="tab"
          aria-selected={call.side === 'chat'}
          className={call.side === 'chat' ? 'active' : ''}
          onClick={() => updateCall((c) => void (c.side = 'chat'))}
        >
          {t('common:apps.chat')}
        </button>
        <button className="cv-side-close" title={t('common:actions.close')} onClick={close}>
          <X size={16} />
        </button>
      </div>
      {call.side === 'people' ? (
        <People call={call} people={people} />
      ) : (
        <Chat accountId={call.accountId} token={call.token} />
      )}
    </aside>
  )
}

function People({ call, people }: { call: ActiveCall; people: SidePerson[] }) {
  const { t } = useTranslation(['calls', 'common'])
  const sorted = useMemo(
    () =>
      [...people].sort(
        (a, b) =>
          Number(b.handRaised) - Number(a.handRaised) ||
          (a.handRaisedAt ?? 0) - (b.handRaisedAt ?? 0) ||
          Number(!!b.self) - Number(!!a.self) ||
          a.name.localeCompare(b.name)
      ),
    [people]
  )
  const { mayMute, onContextMenu, menu } = useParticipantMenu(call.accountId, call.token)
  return (
    <div className="cv-people">
      {menu}
      <AskToModerate call={call} />
      {sorted.map((p) => (
        <div
          key={p.id}
          className={`cv-person${p.speaking ? ' speaking' : ''}`}
          onContextMenu={onContextMenu(p)}
        >
          <Avatar accountId={call.accountId} userId={p.userId} name={p.name} size={32} />
          <span className="cv-person-name">{p.name}</span>
          <span className="cv-person-icons">
            {p.handRaised && (
              <span className="hand" title={t('person.handRaised')}>
                <Hand size={15} />
              </span>
            )}
            {p.videoOn && (
              <span title={t('person.cameraOn')}>
                <Video size={15} />
              </span>
            )}
            {p.muted && (
              <span className="muted" title={t('person.muted')}>
                <MicOff size={15} />
              </span>
            )}
            {mayMute && !p.self && !p.muted && (
              <button
                className="cv-person-mute"
                title={t('person.mute', { name: p.name })}
                onClick={() => muteParticipant(p.id)}
              >
                <MicOff size={15} />
              </button>
            )}
          </span>
        </div>
      ))}
      <button className="cv-people-add" onClick={() => updateCall((c) => void (c.addPeople = true))}>
        <UserPlus size={16} /> {t('side.addPeople')}
      </button>
      <Invited call={call} people={people} />
    </div>
  )
}

/** How often the members are looked at again while the panel is open */
const MEMBERS_REFRESH = 20_000
/** Longer lists start folded */
const FOLDED_FROM = 20

/**
 * Invited but not in the call: the conversation's members, and the people the meeting's calendar event
 * invites, with their answer. Members can be rung, when you may.
 */
function Invited({ call, people }: { call: ActiveCall; people: SidePerson[] }) {
  const { t } = useTranslation(['calls', 'common'])
  const { accountId, token } = call
  const account = useApp((s) => s.accounts[accountId])
  const room = account?.rooms[token]
  const selfId = account?.user?.id ?? ''
  const [members, setMembers] = useState<Participant[] | null>(null)
  const [directoryLoaded, setDirectoryLoaded] = useState(0)
  const [open, setOpen] = useState<boolean | null>(null)
  const [rung, setRung] = useState<Set<number>>(new Set())
  const calendars = useCalendar((s) => s.accounts[accountId])

  // Who is in the call, as a key: the members are looked at again when someone comes or goes
  const inCallKey = people
    .map((p) => p.userId ?? '')
    .sort()
    .join(',')
  useEffect(() => {
    let alive = true
    const load = (): void =>
      void talk(accountId)
        .participants(token)
        .then((m) => alive && setMembers(m))
        .catch(() => alive && setMembers((m) => m ?? []))
    load()
    const timer = setInterval(load, MEMBERS_REFRESH)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [accountId, token, inCallKey])
  useEffect(() => {
    void loadDirectory(accountId).then(() => setDirectoryLoaded(Date.now()))
  }, [accountId])

  const event = useMemo(
    () =>
      meetingEvent(
        [...eventsOf(calendars?.upcoming ?? null), ...eventsOf(calendars?.view ?? null)],
        token,
        Date.now()
      ),
    [calendars?.upcoming, calendars?.view, token]
  )
  const list = useMemo(() => {
    if (!members) return []
    const byEmail = new Map(
      cachedPeople(accountId)
        .filter((p) => p.subline)
        .map((p) => [p.subline!.toLowerCase(), p.id])
    )
    return invitedNotHere({
      members,
      event,
      inCall: new Set(inCallKey.split(',').filter(Boolean)),
      selfId,
      userByEmail: (email) => byEmail.get(email)
    })
    // directoryLoaded: the directory came in, so addresses can be matched to people
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, event, inCallKey, selfId, accountId, directoryLoaded])

  if (!account || !room || !list.length) return null
  const canRing = inviteMode(account, room) === 'add'
  const shown = open ?? list.length < FOLDED_FROM
  return (
    <section className="cv-invited">
      <button className="cv-invited-head" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        {shown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {t('side.invited', { n: list.length })}
      </button>
      {shown &&
        list.map((p) => {
          const label = answerLabel(p)
          const ringable = canRing && p.attendeeId !== undefined && !!p.userId && !p.email
          return (
            <div key={p.key} className={`cv-person invited${p.answer === 'DECLINED' ? ' declined' : ''}`}>
              <Avatar accountId={accountId} userId={p.userId} name={p.name} size={32} />
              <span className="cv-person-name">
                {p.name}
                {label && (
                  <small className={`cv-invited-answer ${p.answer?.toLowerCase() ?? ''}`}>{label}</small>
                )}
              </span>
              {ringable && (
                <button
                  className="icon-btn cv-invited-ring"
                  title={
                    rung.has(p.attendeeId!)
                      ? t('side.ringing', { name: p.name })
                      : t('side.ring', { name: p.name })
                  }
                  disabled={rung.has(p.attendeeId!)}
                  onClick={() =>
                    void ring(accountId, token, p.attendeeId!)
                      .then(() => setRung((s) => new Set(s).add(p.attendeeId!)))
                      .catch((err) =>
                        showToast(
                          t('side.ringFailed', { name: p.name, error: String(err?.message ?? err) }),
                          'error'
                        )
                      )
                  }
                >
                  {rung.has(p.attendeeId!) ? <Check size={15} /> : <BellRing size={15} />}
                </button>
              )}
            </div>
          )
        })}
    </section>
  )
}

function Chat({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation(['calls', 'common'])
  const account = useApp((s) => s.accounts[accountId])
  const room = account?.rooms[token]
  const chat = useApp((s) => s.chats[chatKey(accountId, token)]) ?? emptyChat()
  const collapseReplies = usePrefs((s) => s.collapsedThreads)
  const threadsEnabled = hasFeature(account, 'threads')
  const messages = useMemo(() => {
    const opts = { collapseReplies, nativeThreads: threadsEnabled }
    return chat.ids.map((id) => chat.byId[id]).filter((m) => !isCollapsedReply(m, chat.byId, opts))
  }, [chat.ids, chat.byId, collapseReplies, threadsEnabled])
  const pending = useMemo(() => chat.pending.filter((p) => !p.threadId), [chat.pending])
  const outbox = useOutboxEntries(accountId, token, notInThread)

  if (!account || !room) return <div className="empty-state">{t('side.unavailable')}</div>
  return (
    <div className="cv-chat">
      {chat.error && !messages.length ? (
        <div className="empty-state">
          <h2>{t('side.loadFailed')}</h2>
          <p>{chat.error}</p>
          <p>{t('side.keepsTrying')}</p>
        </div>
      ) : !chat.loaded ? (
        <div className="empty-state">
          <div className="spinner" />
        </div>
      ) : (
        <MessageList
          accountId={accountId}
          token={token}
          messages={messages}
          pending={pending}
          outbox={outbox}
          selfId={account.user?.id}
          selfName={account.user?.displayname}
          participantType={room.participantType}
          canEdit={hasFeature(account, 'edit-messages')}
          hasMoreOlder={chat.hasMoreOlder}
          loadingOlder={chat.loadingOlder}
          onLoadOlder={() => void loadOlder(accountId, token)}
        />
      )}
      <Composer
        accountId={accountId}
        token={token}
        placeholder={t('side.writeTo', { name: room.displayName })}
        disabled={room.readOnly === 1}
      />
    </div>
  )
}
