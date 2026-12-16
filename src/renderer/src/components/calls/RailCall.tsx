import { Maximize2, PhoneOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { leaveCall } from '@renderer/calls/call'
import { callControlsAt } from '@renderer/calls/controls'
import { useCall, type ActiveCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'
import { openRoom, selectAccount } from '@renderer/sync/actions'
import { CompactMicCamera, lines, showCall, useCallSummary } from './CallWidget'

// The call on the left bar, just above your servers (Settings → Chat and calls → During a call → Call
// controls → Left bar): how long it has gone on, mute, camera, hang up and back to the call, stacked in a
// green frame that says you're in a call at a glance. Pointing at it shows the conversation's name; the time
// opens the conversation, and a right-click on mute or camera picks the device.

export function RailCall() {
  const call = useCall((s) => s.active)
  const at = usePrefs((s) => callControlsAt(s.callControls, s.railStyle))
  if (!call || call.expanded || at !== 'rail') return null
  return <Card call={call} />
}

function Card({ call }: { call: ActiveCall }) {
  const { t } = useTranslation('calls')
  const { title, status } = useCallSummary(call)
  return (
    <div className="rail-call" role="group" aria-label={t('callsUx.mini.label', { title })} title={title}>
      <button
        className="rail-call-time"
        title={lines(title, t('widget.goToConversation'))}
        onClick={() => {
          selectAccount(call.accountId)
          openRoom(call.accountId, call.token)
        }}
      >
        <span className={`cw-dot ${call.status}`} />
        <span>{status}</span>
      </button>
      <CompactMicCamera call={call} variant="rail" />
      <button className="rail-btn leave" title={t('controls.leaveCall')} onClick={() => void leaveCall()}>
        <PhoneOff size={18} />
      </button>
      <button className="rail-btn back" title={t('callsUx.mini.back')} onClick={() => showCall(call)}>
        <Maximize2 size={16} />
      </button>
    </div>
  )
}
