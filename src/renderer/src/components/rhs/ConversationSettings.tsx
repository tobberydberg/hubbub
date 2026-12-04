import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Globe, ImageIcon, Mail, Smile, Trash2, Upload, UserPlus, Users, UsersRound } from 'lucide-react'
import { RoomType, type AutocompleteResult, type Participant, type Room } from '@shared/talk-types'
import { talk, type InviteeSource } from '@renderer/api/talk'
import { hasFeature, showToast, type AccountState } from '@renderer/store/app'
import { getSync } from '@renderer/sync/engine'
import { moderate } from '@renderer/sync/moderation'
import { removeGuestPassword, setGuestPassword } from '@renderer/sync/meeting-password'
import { CALENDAR_COLORS } from '../calendar/CalendarSourceDialog'
import { Avatar } from '../common/Avatar'
import { ColorPicker } from '../common/ColorPicker'
import { EmojiPopover } from '../common/EmojiPopover'
import { anchorFrom, Popover, type Anchor } from '../common/Menu'
import { Toggle } from '../common/Modal'
import { RoomIcon } from '../sidebar/Sidebar'
import { GuestPasswordView } from '../calls/MeetingPassword'

// Settings of a conversation in its Info and Members panels: whether calls ring, guests joining with
// the link, the conversation's picture, and adding people, groups, Teams and guests by email.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Whether calls in the conversation ring for you; your own setting */
export function CallNotifications({ account, room }: { account: AccountState; room: Room }) {
  const accountId = account.info.id
  if (!hasFeature(account, 'notification-calls')) return null
  return (
    <div className="mod-row info-toggle">
      <div className="mod-text">
        <div className="mod-title">Ring for calls</div>
        <div className="mod-sub">Off: calls here don’t ring or notify you</div>
      </div>
      <Toggle
        on={room.notificationCalls !== 0}
        onChange={(on) =>
          void moderate(accountId, 'Changing call notifications', () =>
            talk(accountId).setCallNotifications(room.token, on)
          )
        }
      />
    </div>
  )
}

/** Moderators: guests can join with the link, with or without a password */
export function GuestAccess({ account, room }: { account: AccountState; room: Room }) {
  const accountId = account.info.id
  const token = room.token
  const open = room.type === RoomType.Public
  const forced = !!account.caps?.config.conversations?.['force-passwords']
  const [password, setPassword] = useState('')
  /** Turning it on, where Nextcloud wants a password first */
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (what: string, change: () => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true)
    if (await moderate(accountId, what, change, done)) {
      setPassword('')
      setAsking(false)
    }
    setBusy(false)
  }
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!password) return
    void (asking
      ? run(
          'Turning on guest access',
          () => setGuestPassword(accountId, token, password),
          'Guests can join with the link and the password'
        )
      : run('Setting the password', () => setGuestPassword(accountId, token, password), 'Password set'))
  }

  return (
    <div className="info-block moderation">
      <div className="label">
        <Globe size={12} /> Guests
      </div>
      <div className="mod-row">
        <div className="mod-text">
          <div className="mod-title">Guests can join with the link</div>
          <div className="mod-sub">
            People without an account join by the link. Invite them by email under Members.
          </div>
        </div>
        <Toggle
          on={open || asking}
          disabled={busy}
          onChange={(on) => {
            if (!on && asking) return setAsking(false)
            if (on && forced) return setAsking(true)
            void run(
              on ? 'Turning on guest access' : 'Turning off guest access',
              () => talk(accountId).setPublic(token, on),
              on ? 'Guests can join with the link' : 'Only members can join now'
            )
          }}
        />
      </div>
      {open && room.hasPassword && (
        <div className="mod-sub-row pw-current">
          <span>Password</span>
          <GuestPasswordView accountId={accountId} token={token} />
        </div>
      )}
      {(open || asking) && (
        <form className="mod-sub-row" onSubmit={submit}>
          <span>{room.hasPassword ? 'Password set' : 'Password'}</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder={room.hasPassword ? 'New password' : forced ? 'Required' : 'Optional'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="btn btn-tertiary small" disabled={!password || busy}>
            {asking ? 'Turn on' : 'Set'}
          </button>
          {room.hasPassword && !forced && !asking && (
            <button
              type="button"
              className="btn btn-tertiary small"
              disabled={busy}
              onClick={() =>
                void run(
                  'Removing the password',
                  () => removeGuestPassword(accountId, token),
                  'Guests join without a password now'
                )
              }
            >
              Remove
            </button>
          )}
        </form>
      )}
    </div>
  )
}

/** Moderators: the conversation's picture, uploaded or an emoji on a color */
export function RoomPicture({ account, room }: { account: AccountState; room: Room }) {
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
      return showToast('Choose a PNG or JPEG picture', 'error')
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
      showToast(`The picture couldn’t be set: ${errorText(err)}`, 'error')
    } finally {
      setBusy(false)
    }
  }
  const saveEmoji = async (): Promise<void> => {
    if (!emoji) return
    setColoring(null)
    setEmoji(null)
    await moderate(accountId, 'Setting the picture', () =>
      talk(accountId).setEmojiAvatar(token, emoji, color)
    )
  }

  return (
    <div className="info-block">
      <div className="label">
        <ImageIcon size={12} /> Picture
      </div>
      <div className="room-picture">
        <span className="room-picture-current">
          <RoomIcon accountId={accountId} room={room} size={38} />
        </span>
        <button className="btn btn-tertiary small" disabled={busy} onClick={() => file.current?.click()}>
          <Upload size={14} /> Upload…
        </button>
        <button
          className="btn btn-tertiary small"
          disabled={busy}
          onClick={(e) => setPicking(anchorFrom(e.currentTarget))}
        >
          <Smile size={14} /> Emoji…
        </button>
        {room.isCustomAvatar && (
          <button
            className="btn btn-tertiary small"
            title="Remove the picture"
            disabled={busy}
            onClick={() =>
              void moderate(accountId, 'Removing the picture', () => talk(accountId).removeAvatar(token))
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
          <div className="smart-picker-title">Background</div>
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
              Another emoji
            </button>
            <button className="btn btn-primary small" onClick={() => void saveEmoji()}>
              Use it
            </button>
          </div>
        </Popover>
      )}
    </div>
  )
}

const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const SOURCES: Record<InviteeSource, { shareType: number; feature?: string; note: string }> = {
  users: { shareType: 0, note: '' },
  groups: { shareType: 1, feature: 'invite-groups-and-mails', note: 'Group: everyone in it, also later' },
  circles: { shareType: 7, feature: 'circles-support', note: 'Team: everyone in it, also later' },
  emails: {
    shareType: 4,
    feature: 'invite-groups-and-mails',
    note: 'Guest by email: gets a link to join, no account needed'
  }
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
    const t = setTimeout(() => {
      talk(accountId)
        .autocompleteInvitees(room.token, term.trim(), shareTypes)
        .then((r) => alive && setFound(r))
        .catch(() => alive && setFound([]))
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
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
      `Adding ${r.label}`,
      () => talk(accountId).addParticipant(room.token, r.id, r.source as InviteeSource),
      r.source === 'emails' ? `Invited ${r.id} by email` : `Added ${r.label}`
    )
    setBusy(null)
    if (ok) {
      setTerm('')
      onAdded()
    }
  }

  return (
    <Popover anchor={anchor} onClose={onClose} className="popover smart-picker add-members">
      <div className="smart-picker-title">Add to {room.displayName}</div>
      <label className="smart-picker-search">
        <UserPlus size={14} />
        <input
          autoFocus
          placeholder={
            sources.includes('emails') ? 'Name, group, Team or email address' : 'Name, group or Team'
          }
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      <div className="smart-picker-list">
        {results.slice(0, 15).map((r) => {
          const source = r.source as InviteeSource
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
                {(SOURCES[source]?.note || r.subline) && (
                  <span className="spi-sub">{SOURCES[source]?.note || r.subline}</span>
                )}
              </span>
              {busy === `${r.source}/${r.id}` && <span className="spinner small" />}
            </button>
          )
        })}
        {!results.length && (
          <div className="smart-picker-empty">{term.trim() ? 'Nobody found.' : 'Type a name to search.'}</div>
        )}
      </div>
    </Popover>
  )
}
