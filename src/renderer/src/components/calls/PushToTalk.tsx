import { useEffect } from 'react'
import { setMuted } from '@renderer/calls/call'
import { useCall } from '@renderer/store/call'
import { usePrefs } from '@renderer/store/prefs'

// Push to talk, as in Talk on the web: while you're muted in a call, holding Space unmutes you until
// you let go. Not while typing, so Space still makes spaces in the message box.

/**
 * Whether a key goes to something being typed in (or a button). Not by `instanceof HTMLElement`: in the
 * call's own window the elements are of that window, which the main window's HTMLElement doesn't know, so
 * Space in the chat there unmuted instead of typing.
 */
export const typing = (el: EventTarget | null): boolean => {
  const node = el as {
    nodeType?: number
    closest?: (selector: string) => unknown
    isContentEditable?: boolean
  }
  if (node?.nodeType !== 1 || typeof node.closest !== 'function') return false
  return (
    !!node.isContentEditable ||
    !!node.closest('input, textarea, select, button, [contenteditable]:not([contenteditable="false"])')
  )
}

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
