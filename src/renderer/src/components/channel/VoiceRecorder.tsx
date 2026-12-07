import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SendHorizontal, Trash2 } from 'lucide-react'
import { openMicrophoneStream } from '@renderer/calls/devices'
import { encodeWav, recordingName } from '@renderer/lib/wav'
import { showToast } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'

// Recording a voice message in the message box: the microphone records until you send or throw it
// away. It's sent as WAV, like Talk on the web, as a voice message (shown with a player everywhere).

const RATE = 24_000
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** A recording as mono WAV at 24 kHz */
async function toWav(blob: Blob): Promise<ArrayBuffer> {
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    return encodeWav(rendered.getChannelData(0), RATE)
  } finally {
    void ctx.close()
  }
}

export function VoiceRecorder({
  roomName,
  onSend,
  onDone
}: {
  roomName: string
  onSend: (file: File) => void
  onDone: () => void
}) {
  const { t } = useTranslation(['chat', 'common'])
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [state, setState] = useState<'starting' | 'recording' | 'sending'>('starting')
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const keep = useRef(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let meter: AudioContext | null = null
    let alive = true
    const stop = (): void => {
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
      // Sending and leaving both stop it: close the meter once
      void meter?.close().catch(() => undefined)
      meter = null
    }
    void (async () => {
      try {
        if (!(await window.hubbub.calls.mediaAccess('microphone'))) throw new Error(t('voice.noAccess'))
        stream = await openMicrophoneStream(usePrefs.getState().microphoneId)
        if (!alive) return stop()
        const rec = new MediaRecorder(stream)
        rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
        rec.onstop = () => {
          stop()
          if (!keep.current) return onDone()
          const blob = new Blob(chunks.current, { type: rec.mimeType })
          toWav(blob)
            .then((wav) => onSend(new File([wav], recordingName(roomName), { type: 'audio/wav' })))
            .catch((err: unknown) => showToast(t('voice.sendFailed', { error: errorText(err) }), 'error'))
            .finally(onDone)
        }
        rec.start(250)
        recorder.current = rec
        setState('recording')
        const started = Date.now()
        // How loud it is, so you see the microphone hears you
        meter = new AudioContext()
        const analyser = meter.createAnalyser()
        analyser.fftSize = 256
        meter.createMediaStreamSource(stream).connect(analyser)
        const data = new Uint8Array(analyser.frequencyBinCount)
        timer = setInterval(() => {
          setSeconds(Math.floor((Date.now() - started) / 1000))
          analyser.getByteTimeDomainData(data)
          let peak = 0
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128))
          setLevel(Math.min(1, peak / 64))
        }, 100)
      } catch (err) {
        stop()
        showToast(t('voice.micFailed', { error: errorText(err) }), 'error')
        onDone()
      }
    })()
    return () => {
      alive = false
      if (recorder.current?.state === 'recording') recorder.current.stop()
      else stop()
    }
    // Once, for this recording
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const finish = (send: boolean): void => {
    keep.current = send
    if (send) setState('sending')
    if (recorder.current?.state === 'recording') recorder.current.stop()
    else onDone()
  }

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <div className="voice-recorder">
      <span className={`voice-dot${state === 'recording' ? ' on' : ''}`} />
      <span className="voice-time">
        {state === 'starting' ? t('voice.starting') : state === 'sending' ? t('common:status.sending') : time}
      </span>
      <span className="voice-level">
        <span style={{ transform: `scaleX(${level})` }} />
      </span>
      <button
        className="icon-btn small"
        title={t('voice.throwAway')}
        disabled={state === 'sending'}
        onClick={() => finish(false)}
      >
        <Trash2 size={16} />
      </button>
      <button
        className="send-btn"
        title={t('voice.send')}
        disabled={state !== 'recording' || seconds < 1}
        onClick={() => finish(true)}
      >
        <SendHorizontal size={16} />
      </button>
    </div>
  )
}
