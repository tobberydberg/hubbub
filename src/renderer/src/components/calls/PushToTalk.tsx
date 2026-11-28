import { useEffect } from 'react'
import { setMuted } from '@renderer/calls/call'
import { useCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'

// Push to talk, as in Talk on the web: while you're muted in a call, holding Space unmutes you until
// you let go. Not while typing, so Space still makes spaces in the message box.

const typing = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName))

export function PushToTalk({ doc = document }: { doc?: Document }) {
  const inCall = useCall((s) => !!s.active)
  const on = usePrefs((s) => s.pushToTalk)
  useEffect(() => {
    if (!inCall || !on) return
    let talking = false
    const down = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || e.repeat || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (!useCall.getState().active?.muted) return
      e.preventDefault()
      talking = true
      setMuted(false)
    }
    const up = (e: KeyboardEvent): void => {
      if (e.code !== 'Space' || !talking) return
      e.preventDefault()
      talking = false
      setMuted(true)
    }
    // Letting go elsewhere (another app) must not leave the microphone on
    const blur = (): void => {
      if (talking) {
        talking = false
        setMuted(true)
      }
    }
    const win = doc.defaultView ?? window
    doc.addEventListener('keydown', down)
    doc.addEventListener('keyup', up)
    win.addEventListener('blur', blur)
    return () => {
      doc.removeEventListener('keydown', down)
      doc.removeEventListener('keyup', up)
      win.removeEventListener('blur', blur)
      blur()
    }
  }, [inCall, on, doc])
  return null
}
