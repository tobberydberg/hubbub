import { Crown } from 'lucide-react'
import { usePrefs } from '@renderer/store/prefs'
import { useFocus } from '@renderer/sync/focus'
import { Toggle } from '../common/Modal'

// Settings → Notifications → Focus time: when it is, and what still gets through.

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="sr-label">
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

export function FocusSettings() {
  const p = usePrefs()
  const reason = useFocus((s) => s.reason)
  return (
    <>
      <h3 className="settings-subhead">Focus time</h3>
      <p className="settings-intro">
        During focus time only your VIPs (<Crown size={12} /> on their profile, in the person view or their
        contact) and calls notify you. When it ends, one notification sums up what came meanwhile.
        {reason ? ` It’s focus time now: ${reason}.` : ''}
      </p>
      <Row
        title="In meetings"
        sub="While a meeting in your calendar blocks the time (not all-day or free ones)"
      >
        <Toggle on={p.focusBusy} onChange={(v) => p.set({ focusBusy: v })} />
      </Row>
      <Row title="In calls">
        <Toggle on={p.focusCalls} onChange={(v) => p.set({ focusCalls: v })} />
      </Row>
      <Row title="With Do not disturb" sub="Your status on any server">
        <Toggle on={p.focusDnd} onChange={(v) => p.set({ focusDnd: v })} />
      </Row>
      <Row title="Quiet hours" sub="Every day, from–to (it may run over midnight)">
        <span className="focus-hours">
          <input
            type="time"
            className="input"
            aria-label="From"
            value={p.focusQuietFrom}
            disabled={!p.focusQuiet}
            onChange={(e) => p.set({ focusQuietFrom: e.target.value })}
          />
          –
          <input
            type="time"
            className="input"
            aria-label="To"
            value={p.focusQuietTo}
            disabled={!p.focusQuiet}
            onChange={(e) => p.set({ focusQuietTo: e.target.value })}
          />
          <Toggle on={p.focusQuiet} onChange={(v) => p.set({ focusQuiet: v })} />
        </span>
      </Row>
      <Row title="Mentions get through" sub="Off: only VIPs and calls">
        <Toggle on={p.focusMentions} onChange={(v) => p.set({ focusMentions: v })} />
      </Row>
      <Row
        title="Sum up when it ends"
        sub="“While you were focused: 5 messages in 2 conversations and 1 mail”"
      >
        <Toggle on={p.focusSummary} onChange={(v) => p.set({ focusSummary: v })} />
      </Row>
    </>
  )
}
