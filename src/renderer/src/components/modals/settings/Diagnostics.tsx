import { useState } from 'react'
import { FEATURES, isOn } from '@renderer/lib/features'
import { showToast } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { Row } from './ui'

// Settings → About → Diagnostics: a file to send along when reporting a problem, and the log's folder.

export function DiagnosticsSettings() {
  const [includeAddresses, setIncludeAddresses] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const features = usePrefs.getState().features
      const path = await window.hubbub.diagnostics.export({
        includeAddresses,
        features: Object.fromEntries(FEATURES.map((f) => [f.id, isOn(features, f.id)]))
      })
      if (path) showToast('Diagnostics saved')
    } catch (err) {
      showToast(
        `The diagnostics couldn’t be saved: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Row
        title="Export diagnostics"
        sub="Saves a text file to send along when you report a problem: Hubbub’s version, your system, which features are on, your servers’ versions, and the recent log. It never holds passwords, messages or mail, and nothing is sent anywhere: you decide who gets the file."
      >
        <button className="btn btn-tertiary small" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Export diagnostics…'}
        </button>
      </Row>
      <label className="perm-row" style={{ marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={includeAddresses}
          onChange={(e) => setIncludeAddresses(e.target.checked)}
        />
        Include server addresses and the names you sign in with
      </label>
      <Row
        title="Log"
        sub="Hubbub keeps a small log of what went wrong on this computer (at most 5 MB). Passwords and what you write are never logged."
      >
        <button
          className="btn btn-tertiary small"
          onClick={() => void window.hubbub.diagnostics.openLogFolder()}
        >
          Open log folder
        </button>
      </Row>
    </>
  )
}
