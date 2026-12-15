import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Music } from 'lucide-react'
import { media } from '@shared/ipc'
import { FileCard, NotShown, Spinner, useBytes, type ViewProps } from './parts'

// Videos and sounds in the file viewer, in the window's own player. One of your files streams from the
// server (the player reads the parts it needs, so a long one starts at once and can be seeked); a mail's
// attachment plays from memory. Space plays and pauses, ⇧← and ⇧→ go back and forward 10 seconds.

/** A mail's video or sound is read whole: up to this much */
const MAIL_MEDIA_MAX = 300 * 1024 * 1024

export function MediaView(props: ViewProps) {
  const s = props.item.source
  if (s.kind === 'files' && s.path) return <Player {...props} src={media.file(s.accountId, s.path)} />
  if (s.kind === 'mail') return <FromMemory {...props} />
  return <FileCard item={props.item} kind={props.kind} />
}

function FromMemory(props: ViewProps) {
  const bytes = useBytes(props.item, MAIL_MEDIA_MAX)
  const src = useMemo(
    () =>
      bytes.state === 'ready'
        ? URL.createObjectURL(new Blob([bytes.data as BlobPart], { type: props.item.mime || '' }))
        : null,
    [bytes, props.item.mime]
  )
  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src])
  if (bytes.state === 'loading') return <Spinner />
  if (!src) return <NotShown item={props.item} kind={props.kind} bytes={bytes} />
  return <Player {...props} src={src} />
}

function Player({ item, kind, register, src }: ViewProps & { src: string }) {
  const { t } = useTranslation('files')
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(
    () =>
      register({
        playPause: () => {
          const m = el.current
          if (!m) return
          if (m.paused) void m.play().catch(() => undefined)
          else m.pause()
        },
        seek: (seconds) => {
          const m = el.current
          if (m) m.currentTime = Math.max(0, Math.min(m.duration || Infinity, m.currentTime + seconds))
        }
      }),
    [register]
  )

  if (failed) return <FileCard item={item} kind={kind} note={t('preview.cantPlay')} />
  return kind === 'video' ? (
    <div className="fv-media">
      <video ref={el} src={src} controls autoPlay preload="metadata" onError={() => setFailed(true)} />
    </div>
  ) : (
    <div className="fv-media audio">
      <div className="fv-audio-art">
        <Music size={56} strokeWidth={1.5} />
        <div className="fv-card-name">{item.name}</div>
      </div>
      <audio ref={el} src={src} controls autoPlay preload="metadata" onError={() => setFailed(true)} />
    </div>
  )
}
