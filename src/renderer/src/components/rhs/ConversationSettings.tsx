import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe, ImageIcon, Mail, Smile, Trash2, Upload, UserPlus, Users, UsersRound } from 'lucide-react'
import { RoomType, type AutocompleteResult, type Participant, type Room } from '@shared/talk-types'
import { talk, type InviteeSource } from '@renderer/api/talk'
import { hasFeature, showToast, type AccountState } from '@renderer/store/app'
import { getSync } from '@renderer/sync/engine'
import { moderate } from '@renderer/sync/moderation'
import { passwordsForced } from '@renderer/sync/meeting-password'
import { CALENDAR_COLORS } from '../calendar/CalendarSourceDialog'
import { Avatar } from '../common/Avatar'
import { ColorPicker } from '../common/ColorPicker'
import { EmojiPopover } from '../common/EmojiPopover'
import { anchorFrom, Popover, type Anchor } from '../common/Menu'
import { Toggle } from '../common/Modal'
import { RoomIcon } from '../sidebar/Sidebar'
import { GuestPassword } from '../calls/MeetingPassword'

// Settings of a conversation in its Info and Members panels: whether calls ring, guests joining with
// the link, the conversation's picture, and adding people, groups, Teams and guests by email.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Whether calls in the conversation ring for you; your own setting */
export function CallNotifications({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  if (!hasFeature(account, 'notification-calls')) return null
  return (
    <div className="mod-row info-toggle">
      <div className="mod-text">
        <div className="mod-title">{t('settings.ring')}</div>
        <div className="mod-sub">{t('settings.ringSub')}</div>
      </div>
      <Toggle
        on={room.notificationCalls !== 0}
        onChange={(on) =>
          void moderate(accountId, t('settings.changingRing'), () =>
            talk(accountId).setCallNotifications(room.token, on)
          )
        }
      />
    </div>
  )
}

/** Moderators: guests can join with the link, with or without a password (seen, set, changed, removed) */
export function GuestAccess({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const token = room.token
  const open = room.type === RoomType.Public
  const forced = passwordsForced(account)
  /** Turning it on, where Nextcloud wants a password first */
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  return (
    <div className="info-block moderation">
      <div className="label">
        <Globe size={12} /> {t('settings.guests')}
      </div>
      <div className="mod-row">
        <div className="mod-text">
          <div className="mod-title">{t('settings.guestsCanJoin')}</div>
          <div className="mod-sub">{t('settings.guestsSub')}</div>
        </div>
        <Toggle
          on={open || asking}
          disabled={busy}
          onChange={(on) => {
            if (!on && asking) return setAsking(false)
            if (on && forced) return setAsking(true)
            setBusy(true)
            void moderate(
              accountId,
              on ? t('settings.turningOnGuests') : t('settings.turningOffGuests'),
              () => talk(accountId).setPublic(token, on),
              on ? t('settings.guestsCanJoin') : t('settings.onlyMembers')
            ).finally(() => setBusy(false))
          }}
        />
      </div>
      {(open || asking) && (
        <div className="mod-sub-row pw-current">
          <span>{t('settings.password')}</span>
          <GuestPassword
            accountId={accountId}
            token={token}
            editable
            editing={asking}
            onDone={() => setAsking(false)}
          />
        </div>
      )}
    </div>
  )
}

/** Moderators: the conversation's picture, uploaded or an emoji on a color */
export function RoomPicture({ account, room }: { account: AccountState; room: Room }) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const token = room.token
  const file = useRef<HTMLInputElement>(null)
  /** Where the emoji picker opens, and then the color for it (the picker closes itself on a pick) */
  const [picking, setPicking] = useState<Anchor | null>(null)
  const [coloring, setColoring] = useState<Anchor | null>(null)
  const [emoji, setEmoji] = useState<string | null>(null)
  const [color, setColor] = useState(CALENDAR_COLORS[1])
  const [busy, setBusy] = useState(false)
  if (!hasFeature(account, 'avatar')) return null

  const upload = async (f: File): Promise<void> => {
    if (f.type !== 'image/png' && f.type !== 'image/jpeg') {
      return showToast(t('settings.pngOrJpeg'), 'error')
    }
    setBusy(true)
    try {
      const res = await window.hubbub.roomAvatar(
        accountId,
        token,
        new Uint8Array(await f.arrayBuffer()),
        f.type
      )
      if (!res.ok) throw new Error(res.error)
      void getSync(accountId)?.refreshRooms()
    } catch (err) {
      showToast(t('settings.pictureFailed', { error: errorText(err) }), 'error')
    } finally {
      setBusy(false)
    }
  }
  const saveEmoji = async (): Promise<void> => {
    if (!emoji) return
    setColoring(null)
    setEmoji(null)
    await moderate(accountId, t('settings.settingPicture'), () =>
      talk(accountId).setEmojiAvatar(token, emoji, color)
    )
  }

  return (
    <div className="info-block">
      <div className="label">
        <ImageIcon size={12} /> {t('settings.picture')}
      </div>
      <div className="room-picture">
        <span className="room-picture-current">
          <RoomIcon accountId={accountId} room={room} size={38} />
        </span>
        <button className="btn btn-tertiary small" disabled={busy} onClick={() => file.current?.click()}>
          <Upload size={14} /> {t('settings.upload')}
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={busy}
          onClick={(e) => setPicking(anchorFrom(e.currentTarget))}
        >
          <Smile size={14} /> {t('settings.emoji')}
        </button>
        {room.isCustomAvatar && (
          <button
            className="btn btn-tertiary small"
            title={t('settings.removePicture')}
            disabled={busy}
            onClick={() =>
              void moderate(accountId, t('settings.removingPicture'), () =>
                talk(accountId).removeAvatar(token)
              )
            }
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />
      {picking && (
        <EmojiPopover
          anchor={picking}
          onClose={() => setPicking(null)}
          onSelect={(e) => {
            setEmoji(e)
            setColoring(picking)
          }}
        />
      )}
      {coloring && emoji && (
        <Popover
          anchor={coloring}
          onClose={() => {
            setColoring(null)
            setEmoji(null)
          }}
          className="popover room-emoji-menu"
        >
          <div className="smart-picker-title">{t('settings.background')}</div>
          <div className="room-emoji-preview" style={{ background: color }}>
            {emoji}
          </div>
          <ColorPicker colors={CALENDAR_COLORS} value={color} onChange={setColor} />
          <div className="room-emoji-actions">
            <button
              className="btn btn-tertiary small"
              onClick={() => {
                setPicking(coloring)
                setColoring(null)
                setEmoji(null)
              }}
            >
              {t('settings.anotherEmoji')}
            </button>
            <button className="btn btn-primary small" onClick={() => void saveEmoji()}>
              {t('settings.useIt')}
            </button>
          </div>
        </Popover>
      )}
    </div>
  )
}

const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const SOURCES: Record<
  InviteeSource,
  { shareType: number; feature?: string; noteKey?: `addMembers.note.${'group' | 'team' | 'email'}` }
> = {
  users: { shareType: 0 },
  groups: { shareType: 1, feature: 'invite-groups-and-mails', noteKey: 'addMembers.note.group' },
  circles: { shareType: 7, feature: 'circles-support', noteKey: 'addMembers.note.team' },
  emails: { shareType: 4, feature: 'invite-groups-and-mails', noteKey: 'addMembers.note.email' }
}

/** Moderators: add people, groups, Teams or guests by email address to the conversation */
export function AddMembers({
  account,
  room,
  members,
  anchor,
  onClose,
  onAdded
}: {
  account: AccountState
  room: Room
  members: Participant[]
  anchor: Anchor
  onClose: () => void
  onAdded: () => void
}) {
  const { t } = useTranslation('chat')
  const accountId = account.info.id
  const [term, setTerm] = useState('')
  const [found, setFound] = useState<AutocompleteResult[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const sources = (Object.keys(SOURCES) as InviteeSource[]).filter((s) => {
    const feature = SOURCES[s].feature
    return !feature || hasFeature(account, feature)
  })

  useEffect(() => {
    let alive = true
    const shareTypes = sources.map((s) => SOURCES[s].shareType)
    const timer = setTimeout(() => {
      talk(accountId)
        .autocompleteInvitees(room.token, term.trim(), shareTypes)
        .then((r) => alive && setFound(r))
        .catch(() => alive && setFound([]))
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // The sources follow the server's features, which don't change while this is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, room.token, term])

  const inIt = new Set(
    members.map((m) => `${m.actorType}/${m.actorType === 'emails' ? m.invitedActorId : m.actorId}`)
  )
  const email = term.trim()
  const results = found.filter(
    (r) => sources.includes(r.source as InviteeSource) && !inIt.has(`${r.source}/${r.id}`)
  )
  if (
    sources.includes('emails') &&
    VALID_EMAIL.test(email) &&
    !results.some((r) => r.source === 'emails' && r.id === email) &&
    !inIt.has(`emails/${email}`)
  ) {
    results.push({ id: email, label: email, source: 'emails' })
  }

  const add = async (r: AutocompleteResult): Promise<void> => {
    setBusy(`${r.source}/${r.id}`)
    const ok = await moderate(
      accountId,
      t('addMembers.adding', { name: r.label }),
      () => talk(accountId).addParticipant(room.token, r.id, r.source as InviteeSource),
      r.source === 'emails'
        ? t('addMembers.invited', { email: r.id })
        : t('addMembers.added', { name: r.label })
    )
    setBusy(null)
    if (ok) {
      setTerm('')
      onAdded()
    }
  }

  return (
    <Popover anchor={anchor} onClose={onClose} className="popover smart-picker add-members">
      <div className="smart-picker-title">{t('addMembers.title', { name: room.displayName })}</div>
      <label className="smart-picker-search">
        <UserPlus size={14} />
        <input
          autoFocus
          placeholder={
            sources.includes('emails') ? t('addMembers.placeholderEmail') : t('addMembers.placeholder')
          }
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      <div className="smart-picker-list">
        {results.slice(0, 15).map((r) => {
          const source = r.source as InviteeSource
          const noteKey = SOURCES[source]?.noteKey
          const note = (noteKey && t(noteKey)) || r.subline
          return (
            <button
              key={`${r.source}/${r.id}`}
              className="smart-picker-item"
              disabled={busy !== null}
              onClick={() => void add(r)}
            >
              {source === 'users' ? (
                <Avatar accountId={accountId} userId={r.id} name={r.label} size={24} />
              ) : (
                <span className="add-member-icon">
                  {source === 'groups' ? (
                    <Users size={14} />
                  ) : source === 'circles' ? (
                    <UsersRound size={14} />
                  ) : (
                    <Mail size={14} />
                  )}
                </span>
              )}
              <span className="spi-text">
                <span className="spi-title">{r.label}</span>
                {note && <span className="spi-sub">{note}</span>}
              </span>
              {busy === `${r.source}/${r.id}` && <span className="spinner small" />}
            </button>
          )
        })}
        {!results.length && (
          <div className="smart-picker-empty">
            {term.trim() ? t('addMembers.nobodyFound') : t('addMembers.typeName')}
          </div>
        )}
      </div>
    </Popover>
  )
}
