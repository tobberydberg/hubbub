import { useState } from 'react'
import { ClipboardCopy, Copy, Info, Phone } from 'lucide-react'
import { formatDate, formatEventTime } from '@renderer/lib/calendar-time'
import type { MeetingInfo } from '@renderer/lib/meeting-info'
import { copyMeetingInfo, copyMeetingLink, roomMeetingInfo } from '@renderer/sync/meeting-info'
import { Popover, anchorFrom, type Anchor } from '../common/Menu'

// The meeting's link and details from the call: what, when, the link to copy, how to dial in, and
// everything at once to paste into a mail or another chat.

export function MeetingInfoButton({ accountId, token }: { accountId: string; token: string }) {
  const [open, setOpen] = useState<{ anchor: Anchor; info: MeetingInfo } | null>(null)
  return (
    <>
      <button
        className={open ? 'active' : ''}
        title="Meeting link and details"
        onClick={(e) => {
          const info = roomMeetingInfo(accountId, token)
          setOpen(open || !info ? null : { anchor: anchorFrom(e.currentTarget, 'right'), info })
        }}
      >
        <Info size={16} />
      </button>
      {open && (
        <Popover anchor={open.anchor} onClose={() => setOpen(null)} className="popover meeting-info">
          <MeetingInfoCard info={open.info} onDone={() => setOpen(null)} />
        </Popover>
      )}
    </>
  )
}

function MeetingInfoCard({ info, onDone }: { info: MeetingInfo; onDone: () => void }) {
  const { when, phone } = info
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
            aria-label="Meeting link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            className="btn btn-tertiary small"
            onClick={() => {
              copyMeetingLink(info)
              onDone()
            }}
          >
            <Copy size={14} /> Copy link
          </button>
        </div>
      )}
      {info.password && <span className="mi-note">Guests need the password to join by the link.</span>}
      {phone && (
        <div className="mi-phone">
          <Phone size={14} />
          <span>
            Join by phone with conversation ID <b>{phone.conversationId}</b>
            {phone.pin ? ' and your own PIN' : ''}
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
        <ClipboardCopy size={14} /> Copy meeting details
      </button>
    </div>
  )
}
