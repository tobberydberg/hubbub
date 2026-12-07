import { useState } from 'react'
import { ClipboardCopy, Copy, Info, Phone } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import type { MeetingInfo } from '@renderer/lib/meeting-info'
import { copyMeetingInfo, copyMeetingLink, roomMeetingInfo } from '@renderer/sync/meeting-info'
import { Popover, anchorFrom, type Anchor } from '../common/Menu'
import { useApp } from '@renderer/store/app'
import { canModerate } from '@renderer/sync/moderation'
import { RoomType } from '@shared/talk-types'
import { GuestPassword } from './MeetingPassword'

// The meeting's link and details from the call: what, when, the link to copy, how to dial in, and
// everything at once to paste into a mail or another chat.

export function MeetingInfoButton({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation('calls')
  const [open, setOpen] = useState<{ anchor: Anchor; info: MeetingInfo } | null>(null)
  return (
    <>
      <button
        className={open ? 'active' : ''}
        title={t('meeting.button')}
        onClick={(e) => {
          const info = roomMeetingInfo(accountId, token)
          setOpen(open || !info ? null : { anchor: anchorFrom(e.currentTarget, 'right'), info })
        }}
      >
        <Info size={16} />
      </button>
      {open && (
        <Popover anchor={open.anchor} onClose={() => setOpen(null)} className="popover meeting-info">
          <MeetingInfoCard
            accountId={accountId}
            token={token}
            info={open.info}
            onDone={() => setOpen(null)}
          />
        </Popover>
      )}
    </>
  )
}

function MeetingInfoCard({
  accountId,
  token,
  info,
  onDone
}: {
  accountId: string
  token: string
  info: MeetingInfo
  onDone: () => void
}) {
  const { t } = useTranslation('calls')
  const { when, phone } = info
  // Moderators of a conversation guests may join see its password, and can change it
  const moderator = useApp((s) => {
    const room = s.accounts[accountId]?.rooms[token]
    return canModerate(room) && (room?.type === RoomType.Public || room?.type === RoomType.Group)
  })
  return (
    <div className="mi-card">
      <b className="mi-title">{info.title}</b>
      {when && (
        <span className="mi-when">
          {formatDate(when.start, { weekday: 'long' })}
          {when.allDay ? '' : `, ${formatEventTime({ start: when.start, end: when.end, allDay: false })}`}
        </span>
      )}
      {info.link && (
        <div className="mi-link">
          <input
            className="input"
            readOnly
            value={info.link}
            aria-label={t('meeting.link')}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            className="btn btn-tertiary small"
            onClick={() => {
              copyMeetingLink(info)
              onDone()
            }}
          >
            <Copy size={14} /> {t('meeting.copyLink')}
          </button>
        </div>
      )}
      {moderator ? (
        <div className="mi-password">
          <span className="mi-note">{t('password.forGuests')}</span>
          <GuestPassword accountId={accountId} token={token} editable />
        </div>
      ) : (
        info.password && <span className="mi-note">{t('meeting.passwordNeeded')}</span>
      )}
      {phone && (
        <div className="mi-phone">
          <Phone size={14} />
          <span>
            <Trans
              t={t}
              i18nKey={phone.pin ? 'meeting.phonePin' : 'meeting.phone'}
              values={{ id: phone.conversationId }}
              components={{ b: <b /> }}
            />
          </span>
        </div>
      )}
      <button
        className="btn btn-primary small mi-copy-all"
        onClick={() => {
          copyMeetingInfo(info)
          onDone()
        }}
      >
        <ClipboardCopy size={14} /> {t('meeting.copyAll')}
      </button>
    </div>
  )
}
