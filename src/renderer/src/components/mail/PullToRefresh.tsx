import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import {
  PULL_GAP,
  PULL_IDLE,
  pullDone,
  pullProgress,
  pullWheel,
  wheelPixels,
  type PullState
} from '@renderer/lib/mail-pull'

// Pull to refresh at the top of Mail's list (see lib/mail-pull.ts): a ring fills while you keep scrolling up
// there, and when it's full and you stop, Mail looks for new mail, as the refresh button does.

type Phase = { kind: 'idle' } | { kind: 'pulling'; progress: number } | { kind: 'checking' }

export function usePullToRefresh(list: RefObject<HTMLElement | null>, refresh: () => Promise<void>): Phase {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const state = useRef<PullState>(PULL_IDLE)
  const checking = useRef(false)
  const refreshNow = useRef(refresh)
  refreshNow.current = refresh
  useEffect(() => {
    const el = list.current
    if (!el) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const end = (): void => {
      const done = pullDone(state.current)
      state.current = PULL_IDLE
      if (!done || checking.current) return setPhase({ kind: 'idle' })
      checking.current = true
      setPhase({ kind: 'checking' })
      void refreshNow
        .current()
        .catch(() => undefined)
        .finally(() => {
          checking.current = false
          setPhase({ kind: 'idle' })
        })
    }
    const onWheel = (e: WheelEvent): void => {
      if (checking.current || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      state.current = pullWheel(state.current, {
        deltaY: wheelPixels(e.deltaY, e.deltaMode, el.clientHeight),
        scrollTop: el.scrollTop,
        at: e.timeStamp || performance.now()
      })
      clearTimeout(timer)
      timer = setTimeout(end, PULL_GAP)
      if (state.current.gesture !== 'pulling') return
      // The list is at its top: the wheel pulls instead of bouncing it
      e.preventDefault()
      setPhase({ kind: 'pulling', progress: pullProgress(state.current) })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      clearTimeout(timer)
    }
  }, [list])
  return phase
}

/** The ring and its line, above the list's first row */
export function PullIndicator({ phase }: { phase: Phase }) {
  const { t } = useTranslation('mail')
  if (phase.kind === 'idle') return null
  const progress = phase.kind === 'pulling' ? phase.progress : 1
  const r = 9
  const around = 2 * Math.PI * r
  return (
    <div
      className={`mail-pull${phase.kind === 'checking' ? ' checking' : ''}`}
      style={{ height: phase.kind === 'pulling' ? Math.round(16 + progress * 40) : 56 }}
      role="status"
    >
      <svg className="mail-pull-ring" width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <circle className="mail-pull-track" cx="11" cy="11" r={r} />
        <circle
          className="mail-pull-fill"
          cx="11"
          cy="11"
          r={r}
          strokeDasharray={around}
          strokeDashoffset={phase.kind === 'checking' ? around * 0.25 : around * (1 - progress)}
        />
      </svg>
      <span>{phase.kind === 'checking' ? t('listUx.pull.checking') : t('listUx.pull.pull')}</span>
    </div>
  )
}
