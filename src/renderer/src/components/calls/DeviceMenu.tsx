import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { Check, ChevronUp, Sparkles, Volume2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { setBackgroundBlur, switchCamera, switchMicrophone, switchSpeaker } from '@renderer/calls/call'
import { playTestSound, useMediaDevices } from '@renderer/calls/devices'
import { usePrefs } from '@renderer/store/prefs'

// The arrow next to the microphone and camera buttons of a call: switch microphone, speaker or
// camera during the call. It opens inside the call's own markup, so it works in the popped-out
// window as well. The compact call controls (in the sidebar, on the left bar) have no arrows: right-click
// their microphone or camera button for the same menu (useDeviceContextMenu).

const MENU_WIDTH = 280

/** Where the menu goes in the window (fixed, so the sidebar can't clip it) */
type Place = { left: number; bottom: number }

interface Props {
  kind: 'audio' | 'video'
  /** Button style: the call view's (cv) or the sidebar widget's (cw) */
  variant: 'cv' | 'cw'
  disabled?: boolean
}

export function DeviceMenu({ kind, variant, disabled }: Props) {
  const { t } = useTranslation('calls')
  const [place, setPlace] = useState<Place | null>(null)
  const ref = useRef<HTMLSpanElement>(null)

  return (
    <span className="dm-anchor" ref={ref}>
      <button
        className={`${variant}-btn dm-toggle${place ? ' open' : ''}`}
        disabled={disabled}
        title={kind === 'audio' ? t('devices.audio') : t('devices.camera')}
        aria-haspopup="menu"
        aria-expanded={!!place}
        onClick={() => {
          if (place) return setPlace(null)
          // Above the button group, inside the window
          const group = ref.current?.parentElement?.getBoundingClientRect()
          const win = ref.current?.ownerDocument.defaultView
          if (group && win) {
            setPlace({
              left: Math.max(8, Math.min(group.left, win.innerWidth - MENU_WIDTH - 8)),
              bottom: win.innerHeight - group.top + 8
            })
          }
        }}
      >
        <ChevronUp size={14} />
      </button>
      {place && <DevicePopup kind={kind} place={place} inside={ref} onClose={() => setPlace(null)} />}
    </span>
  )
}

/**
 * The menu from a right-click on a microphone or camera button: above it (the sidebar's), or beside it to the
 * right (the left bar's)
 */
export function useDeviceContextMenu(
  kind: 'audio' | 'video',
  side: 'above' | 'right'
): { onContextMenu: (e: MouseEvent<HTMLElement>) => void; menu: ReactNode } {
  const [place, setPlace] = useState<Place | null>(null)
  const ref = useRef<HTMLElement | null>(null)
  const onContextMenu = (e: MouseEvent<HTMLElement>): void => {
    e.preventDefault()
    const button = e.currentTarget
    const box = button.getBoundingClientRect()
    const win = button.ownerDocument.defaultView
    if (!win) return
    ref.current = button
    setPlace(
      side === 'right'
        ? {
            left: Math.min(box.right + 8, win.innerWidth - MENU_WIDTH - 8),
            bottom: Math.max(8, win.innerHeight - box.bottom)
          }
        : {
            left: Math.max(8, Math.min(box.left, win.innerWidth - MENU_WIDTH - 8)),
            bottom: win.innerHeight - box.top + 8
          }
    )
  }
  const menu = place && <DevicePopup kind={kind} place={place} inside={ref} onClose={() => setPlace(null)} />
  return { onContextMenu, menu }
}

/** The menu itself; a click outside it (and outside `inside`) or Esc closes it */
function DevicePopup({
  kind,
  place,
  inside,
  onClose
}: {
  kind: 'audio' | 'video'
  place: Place
  inside: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const { t } = useTranslation('calls')
  const ref = useRef<HTMLDivElement>(null)
  const devices = useMediaDevices(true)
  const prefs = usePrefs()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const doc = ref.current?.ownerDocument
    if (!doc) return
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Node
      if (!ref.current?.contains(target) && !inside.current?.contains(target)) close.current()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close.current()
    }
    doc.addEventListener('pointerdown', onDown)
    doc.addEventListener('keydown', onKey)
    return () => {
      doc.removeEventListener('pointerdown', onDown)
      doc.removeEventListener('keydown', onKey)
    }
  }, [inside])

  const pick = (fn: () => unknown) => (): void => {
    close.current()
    void fn()
  }

  const section = (
    title: string,
    list: MediaDeviceInfo[],
    current: string | null,
    onPick: (id: string | null) => unknown
  ): ReactNode => (
    <>
      <div className="dm-title">{title}</div>
      {[
        { id: null, label: t('devices.systemDefault') },
        // As deviceLabel() in calls/devices, in the window's language
        ...list.map((d, i) => ({ id: d.deviceId, label: d.label || t('devices.unnamed', { n: i + 1 }) }))
      ].map((d) => (
        <button key={d.id ?? 'default'} className="dm-item" onClick={pick(() => onPick(d.id))}>
          <span className="dm-check">{current === d.id && <Check size={14} />}</span>
          <span className="dm-label">{d.label}</span>
        </button>
      ))}
    </>
  )

  return (
    <div className="device-menu" role="menu" ref={ref} style={{ ...place, width: MENU_WIDTH }}>
      {kind === 'audio' ? (
        <>
          {section(t('devices.microphone'), devices.microphones, prefs.microphoneId, switchMicrophone)}
          <div className="dm-sep" />
          {section(t('devices.speaker'), devices.speakers, prefs.speakerId, switchSpeaker)}
          <div className="dm-sep" />
          <button className="dm-item" onClick={() => void playTestSound(prefs.speakerId)}>
            <span className="dm-check">
              <Volume2 size={14} />
            </span>
            <span className="dm-label">{t('devices.testSound')}</span>
          </button>
        </>
      ) : (
        <>
          {section(t('devices.camera'), devices.cameras, prefs.cameraId, switchCamera)}
          <div className="dm-sep" />
          <button className="dm-item" onClick={pick(() => setBackgroundBlur(!prefs.backgroundBlur))}>
            <span className="dm-check">
              {prefs.backgroundBlur ? <Check size={14} /> : <Sparkles size={14} />}
            </span>
            <span className="dm-label">{t('devices.blur')}</span>
          </button>
        </>
      )}
    </div>
  )
}
