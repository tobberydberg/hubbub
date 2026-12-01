import { useState } from 'react'
import { CloudOff, KeyRound, LoaderCircle, ShieldAlert, WifiOff } from 'lucide-react'
import { connectionProblem } from '@renderer/lib/connection'
import { useApp, type AccountState, type AppState } from '@renderer/store/app'
import { getSync, reconnectAll } from '@renderer/sync/engine'
import { isCertificateError } from './Certificate'

// How a lost connection shows: without a network, one bar across the window says so (each server
// would say the same); a server that can't be reached by itself says why in its sidebar, in words.

const isOffline = (a: AccountState): boolean =>
  (a.status === 'offline' || a.status === 'connecting') &&
  connectionProblem(a.error, a.errorStatus).kind === 'offline'

/** Whether the computer has no network: as the system says, or as the servers' errors say */
export const computerOffline = (s: AppState): boolean =>
  !s.networkOnline || s.accountOrder.some((id) => s.accounts[id] && isOffline(s.accounts[id]))

export function OfflineBanner() {
  const offline = useApp(computerOffline)
  const networkOnline = useApp((s) => s.networkOnline)
  if (!offline) return null
  return (
    <div className="offline-banner" role="status">
      {networkOnline ? <LoaderCircle size={14} className="spin" /> : <WifiOff size={14} />}
      {networkOnline ? (
        'Reconnecting…'
      ) : (
        <span>
          <strong>You’re offline.</strong> Hubbub reconnects as soon as you’re back online.
        </span>
      )}
      {!networkOnline && <TryNow className="offline-banner-action" run={reconnectAll} />}
    </div>
  )
}

/** "Try now", which shows it's trying while the attempt runs */
function TryNow({ run, className }: { run: () => void | Promise<void>; className?: string }) {
  const [trying, setTrying] = useState(false)
  return (
    <button
      className={className}
      disabled={trying}
      onClick={() => {
        setTrying(true)
        // At least a moment, so that a quick failure is still seen as an attempt
        void Promise.all([run(), new Promise((r) => setTimeout(r, 600))]).finally(() => setTrying(false))
      }}
    >
      {trying ? 'Trying…' : 'Try now'}
    </button>
  )
}

/** A server's connection problem in its sidebar, with what can be done about it */
export function ConnectionNotice({
  account,
  onSignIn,
  onReviewCertificate
}: {
  account: AccountState
  onSignIn: () => void
  onReviewCertificate: () => void
}) {
  const offline = useApp(computerOffline)
  if (account.status === 'unauthorized') {
    return (
      <Notice icon={<KeyRound size={16} />} tone="error" title="Signed out">
        Your session has expired or the app password was revoked.
        <button className="connection-notice-action" onClick={onSignIn}>
          Sign in again
        </button>
      </Notice>
    )
  }
  // A first connection shows in the middle of the window; a retry only after something went wrong
  const failing = account.status === 'offline' || (account.status === 'connecting' && !!account.error)
  if (!failing || !account.roomsLoaded) return null
  if (isCertificateError(account.error)) {
    return (
      <Notice icon={<ShieldAlert size={16} />} tone="error" title="Certificate not trusted">
        The server’s security certificate isn’t trusted.
        <button className="connection-notice-action" onClick={onReviewCertificate}>
          Review certificate
        </button>
      </Notice>
    )
  }
  // Said once for all servers, across the window
  if (offline) return null
  const problem = connectionProblem(account.error, account.errorStatus)
  return (
    <Notice icon={<CloudOff size={16} />} title={`Can’t reach ${account.info.label}`} detail={problem.detail}>
      {problem.text} Hubbub keeps trying.
      <TryNow className="connection-notice-action" run={() => getSync(account.info.id)?.poke()} />
    </Notice>
  )
}

function Notice({
  icon,
  title,
  detail,
  tone = 'warning',
  children
}: {
  icon: React.ReactNode
  title: string
  detail?: string
  tone?: 'warning' | 'error'
  children: React.ReactNode
}) {
  return (
    <div className={`connection-notice ${tone}`} role="status" title={detail}>
      <span className="connection-notice-icon">{icon}</span>
      <div className="connection-notice-body">
        <div className="connection-notice-title">{title}</div>
        <div className="connection-notice-text">{children}</div>
      </div>
    </div>
  )
}
