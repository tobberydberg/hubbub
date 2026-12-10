import '@fontsource/open-sans/400.css'
import '@fontsource/open-sans/600.css'
import '@fontsource/open-sans/700.css'
import '@fontsource/metropolis/600.css'
import './styles/app.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { leaveCall } from './calls/call'
import { applyTheme } from './lib/themes'
import { applyLanguage } from './i18n'
import { usePrefs } from './store/prefs'
import { bootstrap, wakeAll } from './sync/engine'
import { startPresence } from './sync/presence'
import { startCalendarSync } from './sync/calendar'
import { startMicrosoft } from './sync/microsoft-sync'
import { startExternalSync } from './sync/external'
import { startMailInvitationSync } from './sync/mail-invitations'
import { startMailSync } from './sync/mail'
import { startOutOfOfficeWatch } from './sync/out-of-office'
import { startOfferHoldWatch } from './sync/offer-holds'
import { startMenuBar } from './sync/menubar'
import { startFollowUp } from './sync/followup'
import { startFocus } from './sync/focus'
import { startEventReminders } from './sync/event-reminders'
import { startVip } from './sync/vip'
import { App } from './App'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { reportUncaughtErrors } from './lib/report-errors'
import { installKeyboardAccess } from './components/common/a11y'

// First, so that what goes wrong while starting is in the log too
reportUncaughtErrors()
applyTheme(usePrefs.getState().theme)
// The language first, so that everything starts in it; a change in Settings applies at once
applyLanguage(usePrefs.getState().language)
usePrefs.subscribe((s, before) => {
  if (s.language !== before.language) applyLanguage(s.language)
})
void bootstrap()
startPresence()
startCalendarSync()
startMicrosoft()
startExternalSync()
startMailInvitationSync()
startMailSync()
startOutOfOfficeWatch()
startOfferHoldWatch()
startMenuBar()
startFollowUp()
startVip()
startFocus()
startEventReminders()
// F6 between the parts of the window, and toasts said aloud for screen readers
installKeyboardAccess()
// The computer woke up or was unlocked: everything is asked for again right away
window.hubbub.app.onSystemResume((reason) => {
  window.hubbub.diagnostics.log('info', `Told that the computer is back (${reason})`)
  wakeAll()
})
// Leave the call properly when the app quits
window.hubbub.calls.onHangup(() => void leaveCall().finally(() => window.hubbub.calls.setActive(false)))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary part="Hubbub" whole>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
