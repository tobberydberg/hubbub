import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Ban as BanIcon,
  MoreHorizontal,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Trash2,
  UserMinus
} from 'lucide-react'
import {
  ALL_PERMISSIONS,
  Permission,
  RoomType,
  type Ban,
  type Participant,
  type Room
} from '@shared/talk-types'
import { talk, type TalkBot } from '@renderer/api/talk'
import { fromLocalInput, toLocalInput } from '@renderer/lib/time'
import { hasFeature, type AccountState } from '@renderer/store/app'
import { confirmClearHistory, confirmRemove, isModeratorType, moderate } from '@renderer/sync/moderation'
import { anchorFrom, Menu, MenuItem, MenuSeparator, type Anchor } from '../common/Menu'
import { Modal, Toggle } from '../common/Modal'

// The moderator's part of a conversation's Info panel, and what moderators can do to one member.

const EXPIRATION = [
  { seconds: 0, labelKey: 'moderation.expiry.off' },
  { seconds: 3600, labelKey: 'moderation.expiry.hour' },
  { seconds: 8 * 3600, labelKey: 'moderation.expiry.hours8' },
  { seconds: 86_400, labelKey: 'moderation.expiry.day' },
  { seconds: 7 * 86_400, labelKey: 'moderation.expiry.week' },
  { seconds: 28 * 86_400, labelKey: 'moderation.expiry.weeks4' }
] as const

/** What a person can be allowed, with the Talk feature that has to be there for it */
const PERMISSIONS: {
  bit: number
  labelKey: `moderation.permission.${'startCall' | 'joinCall' | 'audio' | 'video' | 'screen' | 'chat' | 'react'}`
  feature?: string
}[] = [
  { bit: Permission.StartCall, labelKey: 'moderation.permission.startCall' },
  { bit: Permission.JoinCall, labelKey: 'moderation.permission.joinCall' },
  { bit: Permission.Audio, labelKey: 'moderation.permission.audio' },
  { bit: Permission.Video, labelKey: 'moderation.permission.video' },
  { bit: Permission.Screen, labelKey: 'moderation.permission.screen' },
  { bit: Permission.Chat, labelKey: 'moderation.permission.chat', feature: 'chat-permission' },
  { bit: Permission.React, labelKey: 'moderation.permission.react', feature: 'react-permission' }
]

/** Permissions as Talk reports them: 0 means the default, which is everything */
const effective = (p: number | undefined): number => (!p ? ALL_PERMISSIONS : p)

export function ModerationSection({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const token = room.token
  const call = account.caps?.config.call
  const lobbyOn = room.lobbyState === 1
  const group = room.type === RoomType.Group || room.type === RoomType.Public
  const [editing, setEditing] = useState(false)

  return (
    <div className="info-block moderation">
      <div className="label">
        <ShieldCheck size={12} /> {t('moderation.title')}
      </div>

      {hasFeature(account, 'webinary-lobby') && (
        <div className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.lobby')}</div>
            <div className="mod-sub">{t('moderation.lobbySub')}</div>
          </div>
          <Toggle
            on={lobbyOn}
            onChange={(on) =>
              void moderate(
                accountId,
                t('moderation.changingLobby'),
                () => talk(accountId).setLobby(token, on ? 1 : 0),
                on ? t('moderation.lobbyOn') : t('moderation.lobbyOff')
              )
            }
          />
        </div>
      )}
      {lobbyOn && (
        <label className="mod-sub-row">
          <span>{t('moderation.opensAt')}</span>
          <input
            className="input"
            type="datetime-local"
            value={room.lobbyTimer ? toLocalInput(room.lobbyTimer) : ''}
            onChange={(e) => {
              const at = fromLocalInput(e.target.value)
              void moderate(accountId, t('moderation.settingTime'), () =>
                talk(accountId).setLobby(token, 1, at)
              )
            }}
          />
        </label>
      )}

      {!!call?.['sip-enabled'] && group && (
        <div className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.phone')}</div>
            <div className="mod-sub">{t('moderation.phoneSub')}</div>
          </div>
          <Toggle
            on={!!room.sipEnabled}
            onChange={(on) =>
              void moderate(accountId, t('moderation.changingPhone'), () =>
                talk(accountId).setSip(token, on ? 1 : 0)
              )
            }
          />
        </div>
      )}

      {hasFeature(account, 'read-only-rooms') && (
        <div className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.readOnly')}</div>
            <div className="mod-sub">{t('moderation.readOnlySub')}</div>
          </div>
          <Toggle
            on={room.readOnly === 1}
            onChange={(on) =>
              void moderate(accountId, t('moderation.changingReadOnly'), () =>
                talk(accountId).setReadOnly(token, on ? 1 : 0)
              )
            }
          />
        </div>
      )}

      {hasFeature(account, 'message-expiration') && (
        <label className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.expiryTitle')}</div>
            <div className="mod-sub">{t('moderation.expirySub')}</div>
          </div>
          <select
            className="input small"
            value={
              EXPIRATION.some((x) => x.seconds === (room.messageExpiration ?? 0))
                ? (room.messageExpiration ?? 0)
                : ''
            }
            onChange={(e) =>
              void moderate(accountId, t('moderation.changingExpiry'), () =>
                talk(accountId).setMessageExpiration(token, Number(e.target.value))
              )
            }
          >
            {EXPIRATION.map((x) => (
              <option key={x.seconds} value={x.seconds}>
                {t(x.labelKey)}
              </option>
            ))}
            {!EXPIRATION.some((x) => x.seconds === (room.messageExpiration ?? 0)) && (
              <option value="">
                {t('moderation.expiry.hours', { count: Math.round((room.messageExpiration ?? 0) / 3600) })}
              </option>
            )}
          </select>
        </label>
      )}

      {hasFeature(account, 'mention-permissions') && (
        <label className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.mentionAll')}</div>
          </div>
          <select
            className="input small"
            value={room.mentionPermissions ?? 0}
            onChange={(e) =>
              void moderate(accountId, t('moderation.changingMentionAll'), () =>
                talk(accountId).setMentionPermissions(token, Number(e.target.value) as 0 | 1)
              )
            }
          >
            <option value={0}>{t('moderation.everyone')}</option>
            <option value={1}>{t('moderation.moderators')}</option>
          </select>
        </label>
      )}

      {group && hasFeature(account, 'listable-rooms') && (
        <label className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.findable')}</div>
            <div className="mod-sub">{t('moderation.findableSub')}</div>
          </div>
          <select
            className="input small"
            value={room.listable ?? 0}
            onChange={(e) =>
              void moderate(accountId, t('moderation.changingFindable'), () =>
                talk(accountId).setListable(token, Number(e.target.value) as 0 | 1 | 2)
              )
            }
          >
            <option value={0}>{t('moderation.onlyMembers')}</option>
            <option value={1}>{t('moderation.everyoneOnServer')}</option>
            <option value={2}>{t('moderation.everyoneAndGuests')}</option>
          </select>
        </label>
      )}

      {call?.recording && call['recording-consent'] === 2 && (
        <div className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{t('moderation.consent')}</div>
            <div className="mod-sub">{t('moderation.consentSub')}</div>
          </div>
          <Toggle
            on={room.recordingConsent === 1}
            onChange={(on) =>
              void moderate(accountId, t('moderation.changingConsent'), () =>
                talk(accountId).setRecordingConsent(token, on ? 1 : 0)
              )
            }
          />
        </div>
      )}

      <div className="mod-buttons">
        {hasFeature(account, 'conversation-permissions') && (
          <button className="btn btn-tertiary small" onClick={() => setEditing(true)}>
            <SlidersHorizontal size={14} /> {t('moderation.everyoneCanDoMenu')}
          </button>
        )}
        {hasFeature(account, 'clear-history') && (
          <button
            className="btn btn-tertiary small danger"
            onClick={() => confirmClearHistory(accountId, token, room.displayName)}
          >
            <Trash2 size={14} /> {t('moderation.deleteAll')}
          </button>
        )}
      </div>

      {hasFeature(account, 'ban-v1') && <BannedList accountId={accountId} token={token} />}
      {hasFeature(account, 'bots-v1') && <BotsList accountId={accountId} token={token} />}

      {editing && (
        <PermissionsDialog
          account={account}
          title={t('moderation.everyoneCanDo')}
          intro={t('moderation.everyoneCanDoIntro', { name: room.displayName })}
          permissions={effective(room.defaultPermissions)}
          onClose={() => setEditing(false)}
          onSave={(bits) =>
            moderate(
              accountId,
              t('moderation.changingPermissions'),
              () =>
                talk(accountId).setDefaultPermissions(
                  token,
                  bits === null || bits === ALL_PERMISSIONS ? 0 : bits | Permission.Custom
                ),
              t('moderation.permissionsChanged')
            )
          }
        />
      )}
    </div>
  )
}

function BannedList({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation('chat')
  const [bans, setBans] = useState<Ban[] | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let current = true
    talk(accountId)
      .bans(token)
      .then((b) => current && setBans(b))
      .catch(() => current && setBans([]))
    return () => {
      current = false
    }
  }, [accountId, token, tick])

  if (!bans?.length) return null
  return (
    <div className="mod-bans">
      <div className="mod-title">{t('moderation.banned')}</div>
      {bans.map((b) => (
        <div key={b.id} className="mod-ban">
          <BanIcon size={14} />
          <span className="mod-ban-name" title={b.internalNote || undefined}>
            {b.bannedDisplayName || b.bannedId}
            {b.internalNote && <span className="mod-sub"> · {b.internalNote}</span>}
          </span>
          <button
            className="btn btn-tertiary small"
            onClick={() =>
              void moderate(
                accountId,
                t('moderation.lifting'),
                () => talk(accountId).unban(token, b.id),
                t('moderation.banLifted')
              ).then(() => setTick((n) => n + 1))
            }
          >
            {t('moderation.liftBan')}
          </button>
        </div>
      ))}
    </div>
  )
}

function PermissionsDialog({
  account,
  title,
  intro,
  permissions,
  allowDefault,
  onSave,
  onClose
}: {
  account: AccountState
  title: string
  intro: string
  permissions: number
  /** For one person: going back to what everyone can do */
  allowDefault?: boolean
  onSave: (bits: number | null) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [bits, setBits] = useState(permissions)
  const [saving, setSaving] = useState(false)
  const shown = PERMISSIONS.filter((p) => !p.feature || hasFeature(account, p.feature))
  const save = async (value: number | null): Promise<void> => {
    setSaving(true)
    const ok = await onSave(value)
    setSaving(false)
    if (ok) onClose()
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          {allowDefault && (
            <button
              className="btn btn-tertiary status-clear-btn"
              disabled={saving}
              onClick={() => void save(null)}
            >
              {t('moderation.sameAsEveryone')}
            </button>
          )}
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={saving} onClick={() => void save(bits)}>
            {t('common:actions.save')}
          </button>
        </>
      }
    >
      <p className="help" style={{ marginTop: 0 }}>
        {intro}
      </p>
      <div className="perm-list">
        {shown.map((p) => (
          <label key={p.bit} className="perm-row">
            <input
              type="checkbox"
              checked={(bits & p.bit) !== 0}
              onChange={(e) => setBits((b) => (e.target.checked ? b | p.bit : b & ~p.bit))}
            />
            {t(p.labelKey)}
          </label>
        ))}
      </div>
    </Modal>
  )
}

/** The "…" menu of a member, for moderators */
export function MemberActions({
  account,
  room,
  member,
  onChanged
}: {
  account: AccountState
  room: Room
  member: Participant
  onChanged: () => void
}) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const token = room.token
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [dialog, setDialog] = useState<'permissions' | 'ban' | null>(null)
  const moderator = isModeratorType(member.participantType)
  const owner = member.participantType === 1
  const user = member.actorType === 'users'
  const name = member.displayName || member.actorId

  const act = (what: string, fn: () => Promise<unknown>, done?: string) => (): void => {
    setMenu(null)
    void moderate(accountId, what, fn, done).then((ok) => ok && onChanged())
  }

  return (
    <>
      <button
        className="icon-btn small"
        title={t('moderation.moderate')}
        onClick={(e) => setMenu(anchorFrom(e.currentTarget, 'right'))}
      >
        <MoreHorizontal size={16} />
      </button>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)}>
          {!owner &&
            (user || member.actorType === 'guests' || member.actorType === 'emails') &&
            (moderator ? (
              <MenuItem
                icon={<ShieldOff size={18} />}
                label={t('moderation.demote')}
                onClick={act(
                  t('moderation.demoting'),
                  () => talk(accountId).demoteModerator(token, member.attendeeId),
                  t('moderation.demoted', { name })
                )}
              />
            ) : (
              <MenuItem
                icon={<ShieldCheck size={18} />}
                label={t('moderation.promote')}
                onClick={act(
                  t('moderation.promoting'),
                  () => talk(accountId).promoteModerator(token, member.attendeeId),
                  t('moderation.promoted', { name })
                )}
              />
            ))}
          {!moderator && hasFeature(account, 'conversation-permissions') && (
            <MenuItem
              icon={<SlidersHorizontal size={18} />}
              label={t('moderation.permissionsMenu')}
              onClick={() => {
                setMenu(null)
                setDialog('permissions')
              }}
            />
          )}
          {!owner && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<UserMinus size={18} />}
                label={t('moderation.remove')}
                danger
                onClick={() => {
                  setMenu(null)
                  confirmRemove(accountId, token, member, onChanged)
                }}
              />
              {hasFeature(account, 'ban-v1') && !moderator && (
                <MenuItem
                  icon={<BanIcon size={18} />}
                  label={t('moderation.banMenu')}
                  danger
                  onClick={() => {
                    setMenu(null)
                    setDialog('ban')
                  }}
                />
              )}
            </>
          )}
        </Menu>
      )}
      {dialog === 'permissions' && (
        <PermissionsDialog
          account={account}
          title={t('moderation.personCanDo', { name })}
          intro={t('moderation.personCanDoIntro', { room: room.displayName })}
          permissions={effective(member.attendeePermissions || room.defaultPermissions)}
          allowDefault
          onClose={() => setDialog(null)}
          onSave={(bits) =>
            moderate(
              accountId,
              t('moderation.changingPermissions'),
              () =>
                talk(accountId).setAttendeePermissions(
                  token,
                  member.attendeeId,
                  bits === null ? 0 : bits | Permission.Custom
                ),
              t('moderation.permissionsChanged')
            ).then((ok) => {
              if (ok) onChanged()
              return ok
            })
          }
        />
      )}
      {dialog === 'ban' && (
        <BanDialog
          name={name}
          onClose={() => setDialog(null)}
          onBan={(note) =>
            moderate(
              accountId,
              t('moderation.banning'),
              () => talk(accountId).ban(token, member.actorType, member.actorId, note),
              t('moderation.bannedToast', { name })
            ).then((ok) => {
              if (ok) onChanged()
              return ok
            })
          }
        />
      )}
    </>
  )
}

function BanDialog({
  name,
  onBan,
  onClose
}: {
  name: string
  onBan: (note: string) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      title={t('moderation.banTitle', { name })}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={onClose}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const ok = await onBan(note.trim())
              setBusy(false)
              if (ok) onClose()
            }}
          >
            {t('moderation.ban')}
          </button>
        </>
      }
    >
      <p className="help" style={{ marginTop: 0 }}>
        {t('moderation.banText', { name })}
      </p>
      <label className="field-label">{t('moderation.banNote')}</label>
      <input
        className="input"
        value={note}
        maxLength={4000}
        onChange={(e) => setNote(e.target.value)}
        autoFocus
      />
    </Modal>
  )
}

/** The server's Talk bots, turned on or off for this conversation */
function BotsList({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation('chat')
  const [bots, setBots] = useState<TalkBot[] | null>(null)
  const load = (): void =>
    void talk(accountId)
      .bots(token)
      .then(setBots)
      .catch(() => setBots([]))
  useEffect(load, [accountId, token])
  if (!bots?.length) return null
  return (
    <div className="mod-bots">
      <div className="mod-title">{t('moderation.bots')}</div>
      {bots.map((b) => (
        <div key={b.id} className="mod-row">
          <div className="mod-text">
            <div className="mod-title">{b.name}</div>
            <div className="mod-sub">
              {[b.description, b.state === 2 ? t('moderation.botAlwaysOn') : ''].filter(Boolean).join(' · ')}
            </div>
          </div>
          <Toggle
            on={b.state !== 0}
            disabled={b.state === 2}
            onChange={(on) =>
              void moderate(
                accountId,
                on ? t('moderation.botTurningOn') : t('moderation.botTurningOff'),
                () => talk(accountId).setBot(token, b.id, on),
                on ? t('moderation.botOn', { name: b.name }) : t('moderation.botOff', { name: b.name })
              ).then(load)
            }
          />
        </div>
      ))}
    </div>
  )
}
