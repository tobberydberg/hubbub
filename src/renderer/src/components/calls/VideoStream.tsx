import { useEffect, useRef } from 'react'

// A video of the call (someone's camera, a shared screen), which also plays in the call's other windows.

export function VideoStream(props: {
  stream: MediaStream
  version: number
  mirror?: boolean
  contain?: boolean
}) {
  const { stream, version } = props
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    void el.play().catch(() => undefined)
  }, [stream, version])
  const className = [props.mirror ? 'mirror' : '', props.contain ? 'contain' : ''].filter(Boolean).join(' ')
  // Sound plays through the call's audio elements, so the video stays muted
  return <video ref={ref} className={className || undefined} autoPlay playsInline muted />
}
