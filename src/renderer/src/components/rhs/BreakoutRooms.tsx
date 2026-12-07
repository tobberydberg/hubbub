import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DoorOpen, LifeBuoy, Megaphone, Play, Square, Trash2, Undo2, Users } from 'lucide-react'
import type { Participant, Room } from '@shared/talk-types'
import { talk } from '@renderer/api/talk'
import { t } from '@renderer/i18n'
import { startCall } from '@renderer/calls/call'
import { setApp, showToast, useApp, type AccountState } from '@renderer/store/app'
import { useCall } from '@renderer/store/call'
import { openRoom } from '@renderer/sync/actions'
import { canModerate, moderate } from '@renderer/sync/moderation'
import { Modal } from '../common/Modal'

// Breakout rooms: a moderator splits a conversation's call into smaller rooms for a while. Talk
// creates a conversation per room (listed under the main one, not in the sidebar), and moves people
// in a call to their room when the rooms start and back when they stop.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The breakout rooms of a conversation you're in */
export function useBreakoutRooms(accountId: string, token: string): Room[] {
  const rooms = useApp((s) => s.accounts[accountId]?.rooms)
  return useMemo(
    () =>
      Object.values(rooms ?? {})
        .filter((r) => r.objectType === 'room' && r.objectId === token)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true })),
    [rooms, token]
  )
}

/** Opens a breakout room, and moves a running call there */
async function goTo(accountId: string, parent: Room, target: Room): Promise<void> {
  try {
    // In free mode people choose their room themselves
    if (parent.breakoutRoomMode === 3 && !canModerate(parent)) {
      await talk(accountId).switchBreakoutRoom(parent.token, target.token)
    }
    openRoom(accountId, target.token)
    const call = useCall.getState().active
    if (call?.accountId === accountId && (call.token === parent.token || call.token !== target.token)) {
      await startCall(accountId, target.token)
    }
  } catch (err) {
    showToast(t('chat:breakout.goToFailed', { name: target.displayName, error: errorText(err) }), 'error')
  }
}

/** Above the chat: breakout rooms are open (in the main conversation), or you're in one */
export function BreakoutBanner({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const children = useBreakoutRooms(accountId, room.token)
  const parent = useApp((s) =>
    room.objectType === 'room' && room.objectId ? s.accounts[accountId]?.rooms[room.objectId] : undefined
  )

  if (room.objectType === 'room') {
    const helpAsked = room.breakoutRoomStatus === 2
    return (
      <div className="breakout-banner">
        <DoorOpen size={18} />
        <span className="breakout-text">
          {parent ? t('breakout.roomOf', { name: parent.displayName }) : t('breakout.room')}
          {helpAsked && <span className="breakout-help"> · {t('breakout.youAskedForHelp')}</span>}
        </span>
        <button
          className="ev-btn light"
          onClick={() =>
            void moderate(accountId, helpAsked ? t('breakout.withdrawing') : t('breakout.asking'), () =>
              talk(accountId).requestAssistance(room.token, !helpAsked)
            )
          }
        >
          <LifeBuoy size={15} /> {helpAsked ? t('breakout.neverMind') : t('breakout.askForHelp')}
        </button>
        {parent && (
          <button className="ev-btn light" onClick={() => void goBack(accountId, parent, room)}>
            <Undo2 size={15} /> {t('breakout.backTo', { name: parent.displayName })}
          </button>
        )}
      </div>
    )
  }

  if (!room.breakoutRoomMode || room.breakoutRoomStatus !== 1 || !children.length) return null
  const moderator = canModerate(room)
  const help = children.filter((c) => c.breakoutRoomStatus === 2)
  return (
    <div className="breakout-banner">
      <DoorOpen size={18} />
      <span className="breakout-text">
        {t('breakout.open')}
        {moderator && help.length > 0 && (
          <span className="breakout-help">
            {' · '}
            {t('breakout.askedForHelp', { names: help.map((h) => h.displayName).join(', ') })}
          </span>
        )}
      </span>
      {(moderator ? (help.length ? help : children.slice(0, 3)) : children).map((c) => (
        <button key={c.token} className="ev-btn" onClick={() => void goTo(accountId, room, c)}>
          {t('breakout.goTo', { name: c.displayName })}
        </button>
      ))}
      {moderator && (
        <button
          className="ev-btn light"
          onClick={() => setApp({ rhs: { type: 'info', accountId, token: room.token } })}
        >
          {t('breakout.manage')}
        </button>
      )}
    </div>
  )
}

async function goBack(accountId: string, parent: Room, room: Room): Promise<void> {
  openRoom(accountId, parent.token)
  const call = useCall.getState().active
  if (call?.accountId === accountId && call.token === room.token) await startCall(accountId, parent.token)
}

/** The moderator's breakout rooms, in the Info panel */
export function BreakoutSection({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation(['chat', 'common'])
  const accountId = account.info.id
  const token = room.token
  const children = useBreakoutRooms(accountId, token)
  const [people, setPeople] = useState<(Participant & { roomToken: string })[]>([])
  const [dialog, setDialog] = useState<'create' | 'broadcast' | null>(null)
  const configured = !!room.breakoutRoomMode
  const started = room.breakoutRoomStatus === 1

  useEffect(() => {
    if (!configured) return
    let current = true
    const load = (): void =>
      void talk(accountId)
        .breakoutParticipants(token)
        .then((p) => current && setPeople(p))
        .catch(() => undefined)
    load()
    const timer = setInterval(load, 10_000)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [accountId, token, configured, started])

  return (
    <div className="info-block moderation">
      <div className="label">
        <DoorOpen size={12} /> {t('breakout.title')}
      </div>
      {!configured ? (
        <>
          <p className="mod-sub" style={{ margin: '0 0 8px' }}>
            {t('breakout.intro')}
          </p>
          <button className="btn btn-tertiary small" onClick={() => setDialog('create')}>
            <Users size={14} /> {t('breakout.setUpMenu')}
          </button>
        </>
      ) : (
        <>
          <div className="breakout-list">
            {children.map((c) => {
              const inRoom = people.filter((p) => p.roomToken === c.token)
              return (
                <div key={c.token} className="breakout-room">
                  <div className="breakout-room-head">
                    <span className="mod-title">{c.displayName}</span>
                    {c.breakoutRoomStatus === 2 && (
                      <span className="breakout-help">
                        <LifeBuoy size={12} /> {t('breakout.asksForHelp')}
                      </span>
                    )}
                    <button className="link-btn" onClick={() => void goTo(accountId, room, c)}>
                      {t('breakout.join')}
                    </button>
                  </div>
                  <div className="mod-sub">
                    {inRoom.length
                      ? inRoom.map((p) => p.displayName || p.actorId).join(', ')
                      : t('breakout.nobodyYet')}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mod-buttons">
            {started ? (
              <button
                className="btn btn-tertiary small"
                onClick={() =>
                  void moderate(
                    accountId,
                    t('breakout.closing'),
                    () => talk(accountId).stopBreakoutRooms(token),
                    t('breakout.everyoneBack')
                  )
                }
              >
                <Square size={14} /> {t('breakout.close')}
              </button>
            ) : (
              <button
                className="btn btn-primary small"
                onClick={() =>
                  void moderate(
                    accountId,
                    t('breakout.opening'),
                    () => talk(accountId).startBreakoutRooms(token),
                    t('breakout.opened')
                  )
                }
              >
                <Play size={14} /> {t('breakout.openRooms')}
              </button>
            )}
            {started && (
              <button className="btn btn-tertiary small" onClick={() => setDialog('broadcast')}>
                <Megaphone size={14} /> {t('breakout.messageAllMenu')}
              </button>
            )}
            {!started && (
              <button
                className="btn btn-tertiary small danger"
                onClick={() =>
                  void moderate(
                    accountId,
                    t('breakout.removing'),
                    () => talk(accountId).removeBreakoutRooms(token),
                    t('breakout.removed')
                  )
                }
              >
                <Trash2 size={14} /> {t('common:actions.remove')}
              </button>
            )}
          </div>
        </>
      )}
      {dialog === 'create' && (
        <CreateDialog accountId={accountId} token={token} onClose={() => setDialog(null)} />
      )}
      {dialog === 'broadcast' && (
        <BroadcastDialog accountId={accountId} token={token} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}

function CreateDialog({
  accountId,
  token,
  onClose
}: {
  accountId: string
  token: string
  onClose: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [amount, setAmount] = useState(2)
  const [mode, setMode] = useState<1 | 3>(1)
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={t('breakout.setUp')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || amount < 1 || amount > 20}
            onClick={async () => {
              setBusy(true)
              const ok = await moderate(
                accountId,
                t('breakout.settingUp'),
                () => talk(accountId).configureBreakoutRooms(token, mode, amount),
                t('breakout.ready', { count: amount })
              )
              setBusy(false)
              if (ok) onClose()
            }}
          >
            {t('breakout.create')}
          </button>
        </>
      }
    >
      <label className="field-label">{t('breakout.number')}</label>
      <input
        className="input"
        type="number"
        min={1}
        max={20}
        value={amount}
        onChange={(e) => setAmount(Number(e.target.value))}
      />
      <label className="field-label">{t('breakout.whoGoesWhere')}</label>
      <div className="perm-list">
        <label className="perm-row">
          <input type="radio" checked={mode === 1} onChange={() => setMode(1)} />
          {t('breakout.automatic')}
        </label>
        <label className="perm-row">
          <input type="radio" checked={mode === 3} onChange={() => setMode(3)} />
          {t('breakout.free')}
        </label>
      </div>
    </Modal>
  )
}

function BroadcastDialog({
  accountId,
  token,
  onClose
}: {
  accountId: string
  token: string
  onClose: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={t('breakout.messageAll')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || !message.trim()}
            onClick={async () => {
              setBusy(true)
              const ok = await moderate(
                accountId,
                t('breakout.sending'),
                () => talk(accountId).broadcastToBreakoutRooms(token, message.trim()),
                t('breakout.sentToAll')
              )
              setBusy(false)
              if (ok) onClose()
            }}
          >
            {t('common:actions.send')}
          </button>
        </>
      }
    >
      <textarea
        className="input"
        rows={3}
        autoFocus
        placeholder={t('breakout.messagePlaceholder')}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
    </Modal>
  )
}
