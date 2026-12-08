import { app } from 'electron'
import { mt } from './i18n'

// Hubbub as the system's app for email links (mailto:), as chosen in Settings → Desktop. Only the installed app
// can be it: a development build doing so would take email links from the installed Hubbub (or from the
// system's mail app) on the developer's computer. The links themselves arrive like Hubbub links do (see
// deep-link.ts), and the window opens them in Mail's composer.

const possible = (): boolean => app.isPackaged && !process.env.HUBBUB_USER_DATA

export function mailtoState(): { isDefault: boolean; possible: boolean } {
  return { isDefault: possible() && app.isDefaultProtocolClient('mailto'), possible: possible() }
}

export function setMailtoHandler(on: boolean): { isDefault: boolean; possible: boolean } {
  if (!possible()) throw new Error(mt('polish2.mail.onlyInstalledApp'))
  if (on) app.setAsDefaultProtocolClient('mailto')
  else app.removeAsDefaultProtocolClient('mailto')
  return mailtoState()
}
