import { Phone, PhoneOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { RoomType, type Room } from '@shared/talk-types'
import { startCall } from '@renderer/calls/call'
import { useIncomingWindow } from '@renderer/calls/incoming-window'
import { dismissIncoming } from '@renderer/calls/ringing'
import { openRoom, selectAccount } from '@renderer/sync/actions'
import { useApp } from '@renderer/store/app'
import { useCall, type IncomingCall } from '@renderer/store/call'
import { RoomIcon } from '../sidebar/Sidebar'
import { roomTitle } from '@renderer/lib/rooms'

export function IncomingCalls() {
  const incoming = useCall((s) => s.incoming)
  // While Hubbub isn't in front they show in their own window over other apps (IncomingCallWindow)
  const inWindow = useIncomingWindow((s) => s.open)
  if (!incoming.length || inWindow) return null
  return (
    <div className="incoming-calls">
      {incoming.map((c) => (
        <Card key={`${c.accountId}/${c.token}`} call={c} />
      ))}
    </div>
  )
}

/** What a ringing call says: who, what (and on which server), and the whole sentence for screen readers */
export function useIncomingText(call: IncomingCall): {
  room: Room
  direct: boolean
  title: string
  sub: string
  label: string
} | null {
  const { t } = useTranslation('calls')
  const account = useApp((s) => s.accounts[call.accountId])
  const multi = useApp((s) => s.accountOrder.length > 1)
  const room = account?.rooms[call.token]
  if (!account || !room) return null
  const direct = room.type === RoomType.OneToOne
  const name = roomTitle(room, account.user?.displayname)
  const title = direct ? name : call.caller || name
  const sub = direct
    ? t('incoming.callingYou')
    : call.caller
      ? t('incoming.startedIn', { name })
      : t('incoming.started')
  const label = direct
    ? t('incoming.labelDirect', { name: title })
    : call.caller
      ? t('incoming.labelStartedIn', { caller: title, name })
      : t('incoming.labelStarted', { name: title })
  return { room, direct, title, sub: multi ? `${sub} · ${account.info.label}` : sub, label }
}

export function joinIncoming(call: IncomingCall): void {
  dismissIncoming(call.accountId, call.token)
  // With the call view open, the new call takes its place there; otherwise show its conversation
  if (!useCall.getState().active?.expanded) {
    selectAccount(call.accountId)
    openRoom(call.accountId, call.token)
  }
  void startCall(call.accountId, call.token)
}

function Card({ call }: { call: IncomingCall }) {
  const { t } = useTranslation('calls')
  const text = useIncomingText(call)
  if (!text) return null

  return (
    <div className="incoming-call" role="alertdialog" aria-label={text.label}>
      <span className="ic-avatar">
        <RoomIcon accountId={call.accountId} room={text.room} />
      </span>
      <div className="ic-text">
        <div className="ic-title">{text.title}</div>
        <div className="ic-sub">{text.sub}</div>
      </div>
      <button
        className="ic-btn decline"
        title={t('incoming.decline')}
        onClick={() => dismissIncoming(call.accountId, call.token)}
      >
        <PhoneOff size={18} />
      </button>
      <button className="ic-btn join" title={t('callButton.join')} onClick={() => joinIncoming(call)}>
        <Phone size={18} />
        {t('incoming.join')}
      </button>
    </div>
  )
}
