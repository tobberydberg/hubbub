import { useState } from 'react'
import { media } from '@shared/ipc'
import { colorFor, initials } from '@renderer/lib/messages'

interface Props {
  accountId: string
  name: string
  size?: number
  /** Nextcloud user id; when omitted only initials are shown */
  userId?: string
  /** Room token; shows the conversation avatar instead of a user avatar */
  roomToken?: string
  roomVersion?: string
  status?: string | null
  square?: boolean
  dark?: boolean
  /** Only a picture the user uploaded, else our initials instead of the one Nextcloud draws */
  uploadedOnly?: boolean
}

export function Avatar({
  accountId,
  name,
  size = 32,
  userId,
  roomToken,
  roomVersion,
  status,
  square,
  dark,
  uploadedOnly
}: Props) {
  const src = roomToken
    ? media.roomAvatar(accountId, roomToken, roomVersion, dark)
    : userId
      ? media.userAvatar(accountId, userId, size > 48 ? 128 : 64, uploadedOnly)
      : null
  const [failed, setFailed] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const showImage = src && failed !== src
  // Without a picture of their own the initials stay, so they show until one has loaded
  const waiting = uploadedOnly && loaded !== src

  return (
    <span className={`avatar${square ? ' square' : ''}`} style={{ width: size, height: size }}>
      {showImage && (
        <img
          src={src}
          alt=""
          draggable={false}
          hidden={!!waiting}
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
        />
      )}
      {(!showImage || waiting) && (
        <span
          className="avatar-fallback"
          style={{ background: colorFor(userId ?? name), fontSize: size * 0.4 }}
        >
          {initials(name)}
        </span>
      )}
      {status !== undefined && status !== null && <span className={`status-dot ${status}`} />}
    </span>
  )
}
