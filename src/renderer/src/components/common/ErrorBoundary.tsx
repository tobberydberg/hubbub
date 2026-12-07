import { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { errorDetails, reportError } from '@renderer/lib/report-errors'

// A part of the window that fails to draw (a bug, or data nobody expected) shows this in its place instead
// of taking the whole window with it: the rest of Hubbub keeps working, and the part can be loaded again.
// What happened goes to the log (Settings → About).

interface Props {
  /** What the part is, in English: "Chat", "Mail", "The sidebar" (for the log and the automated checks) */
  part: string
  /** … as the user knows it, in the window's language (else the part) */
  label?: string
  /** The part is shown afresh when this changes (the user went somewhere else) */
  resetKey?: string
  /** For the whole window: loading again means loading Hubbub again */
  whole?: boolean
  /**
   * How much room the part has: the middle of the window (the default), a narrow column (a sidebar), or
   * next to nothing (the server list, the top bar): then only a button to load it again
   */
  size?: 'full' | 'column' | 'button'
  /** Parts that come and go by themselves (a banner, a call ringing) go away, and are tried again shortly */
  quiet?: boolean
  /** Told when the part failed, to put away what can't be shown (a dialog) */
  onError?: () => void
  children: ReactNode
}

/** A quiet part that failed is tried again after this long */
const QUIET_RETRY = 10_000

interface State {
  error: Error | null
  details: string
  /** Counts up to draw the part afresh */
  attempt: number
  copied: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, details: '', attempt: 0, copied: false }
  private retry: ReturnType<typeof setTimeout> | undefined

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const where = (info.componentStack ?? '').split('\n').slice(0, 12).join('\n')
    reportError(`${this.props.part} failed to draw`, error, where ? `in${where}` : '')
    this.setState({ details: `${this.props.part}\n${errorDetails(error)}${where ? `\n\nIn:${where}` : ''}` })
    this.props.onError?.()
    if (this.props.quiet) this.retry = setTimeout(this.again, QUIET_RETRY)
  }

  componentWillUnmount(): void {
    clearTimeout(this.retry)
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.again()
  }

  again = (): void => {
    if (this.props.whole) return window.location.reload()
    clearTimeout(this.retry)
    untrip(this.props.part)
    this.setState((s) => ({ error: null, details: '', attempt: s.attempt + 1, copied: false }))
  }

  copy = (): void => {
    const text = this.state.details || errorDetails(this.state.error)
    void navigator.clipboard.writeText(text).then(
      () => this.setState({ copied: true }),
      () => undefined
    )
  }

  render(): ReactNode {
    const { part, label, whole, quiet, size = 'full', children } = this.props
    if (!this.state.error) {
      return (
        <Attempt key={this.state.attempt}>
          {window.hubbub.diagnostics.testing && <Tripwire part={part} />}
          {children}
        </Attempt>
      )
    }
    if (quiet) return null
    return (
      <PartError
        part={part}
        label={label ?? part}
        whole={whole}
        size={size}
        copied={this.state.copied}
        again={this.again}
        copy={this.copy}
      />
    )
  }
}

/** What shows in place of a part that failed */
function PartError({
  part,
  label,
  whole,
  size,
  copied,
  again,
  copy
}: {
  part: string
  label: string
  whole?: boolean
  size: 'full' | 'column' | 'button'
  copied: boolean
  again: () => void
  copy: () => void
}) {
  const { t } = useTranslation()
  if (size === 'button') {
    return (
      <div className="part-error button" role="alert" data-part={part}>
        <button title={t('errorBoundary.buttonTitle', { part: label })} onClick={again}>
          <TriangleAlert size={18} />
        </button>
      </div>
    )
  }
  return (
    <div className={`part-error ${whole ? 'whole' : size}`} role="alert" data-part={part}>
      <TriangleAlert size={size === 'column' ? 28 : 40} strokeWidth={1.5} />
      <h2>{whole ? t('errorBoundary.wholeTitle') : t('errorBoundary.title')}</h2>
      <p>{whole ? t('errorBoundary.wholeText') : t('errorBoundary.text', { part: label })}</p>
      <div className="part-error-actions">
        <button className="btn btn-primary" onClick={again}>
          {whole ? t('errorBoundary.reloadHubbub') : t('errorBoundary.reloadPart')}
        </button>
        <button className="btn btn-tertiary" onClick={copy}>
          {copied ? t('errorBoundary.copied') : t('errorBoundary.copyDetails')}
        </button>
      </div>
    </div>
  )
}

/** Its key changes to draw what's inside from scratch */
function Attempt({ children }: { children: ReactNode }) {
  return <>{children}</>
}

// --- For the automated checks -------------------------------------------------------------------
// `window.__hubbubTrip('Chat')` makes that part fail as a bug in it would, to see it contained. Only there
// when Hubbub runs under its checks.

const tripped = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
const changed = (): void => {
  version++
  listeners.forEach((l) => l())
}
const untrip = (part: string): void => {
  if (tripped.delete(part)) changed()
}

function Tripwire({ part }: { part: string }) {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version
  )
  if (tripped.has(part)) throw new Error(`Tripped on purpose: ${part}`)
  return null
}

if (window.hubbub.diagnostics.testing) {
  ;(window as unknown as { __hubbubTrip: (part: string) => void }).__hubbubTrip = (part) => {
    tripped.add(part)
    changed()
  }
}
