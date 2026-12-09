import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppWindow, CalendarDays, Image, Laptop } from 'lucide-react'
import type { MailAttachment } from '@shared/mail'
import { canOpenOutside } from '@renderer/lib/open-outside'
import { setApp, showToast } from '@renderer/store/app'
import { useCalendar } from '@renderer/store/calendar'
import { refreshCalendars } from '@renderer/sync/calendar'
import { mayAnswer, useCalendarAccess } from '@renderer/sync/calendar-access'
import { useApps, useDefaultApp } from '@renderer/sync/files-outside'
import { Menu, MenuItem, type Anchor } from '../common/Menu'
import { OpenWithItems } from '../common/OpenWithItems'

// "Open" on a mail's attachment: in Hubbub where Hubbub has a way to show it (a calendar file into
// Calendar's import, a picture in the viewer), in this computer's default app for it, or with another app
// on this computer that opens it (Open with), as Files does.

/** A calendar file, by its type or its name */
export const isCalendarFile = (a: MailAttachment): boolean =>
  /^(text|application)\/(calendar|ics)\b/i.test(a.type) || /\.(ics|ical|ifb|vcs)$/i.test(a.name)

/** A picture Hubbub's viewer shows */
const isPicture = (a: MailAttachment): boolean => a.type.startsWith('image/') && !/svg/.test(a.type)

/** Whether an attachment gets the menu: one Hubbub can show, or one that may be opened in an app */
export const hasOpenChoice = (a: MailAttachment): boolean =>
  isCalendarFile(a) || isPicture(a) || canOpenOutside(a.name)

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

export function AttachmentOpenMenu({
  accountId,
  bodyKey,
  attachment: a,
  anchor,
  onPreview,
  onClose
}: {
  accountId: string
  bodyKey: string
  attachment: MailAttachment
  anchor: Anchor
  /** Shows a picture in Hubbub's viewer */
  onPreview: () => void
  onClose: () => void
}) {
  const { t } = useTranslation(['mail', 'files'])
  const outside = canOpenOutside(a.name)
  const defaultApp = useDefaultApp(outside ? a.name : null)
  const apps = useApps(outside ? a.name : null)
  const [openWith, setOpenWith] = useState(false)
  const calendarOk = mayAnswer(useCalendarAccess(accountId))
  const run = (fn: () => void) => () => {
    onClose()
    fn()
  }
  const inApp = (appId?: string): void => {
    void window.hubbub.mail
      .openAttachment(bodyKey, a.id, appId)
      .then((app) => app && showToast(t('openwith.openedIn', { name: a.name, app })))
      .catch((err) => showToast(errorText(err), 'error'))
  }
  // Calendar's import of the file: its events, into the calendar chosen, nobody told
  const importIt = async (): Promise<void> => {
    try {
      const data = await window.hubbub.mail.attachment(bodyKey, a.id, 'data')
      const text = new TextDecoder().decode(data as Uint8Array)
      if (!useCalendar.getState().accounts[accountId]?.calendars) await refreshCalendars(accountId)
      setApp({ modal: { type: 'calendar-io', accountId, mode: 'import', file: { name: a.name, text } } })
    } catch (err) {
      showToast(errorText(err), 'error')
    }
  }
  if (openWith)
    return (
      <Menu anchor={anchor} onClose={onClose}>
        <OpenWithItems apps={apps} onPick={(appId) => run(() => inApp(appId))()} />
      </Menu>
    )
  return (
    <Menu anchor={anchor} onClose={onClose}>
      {isCalendarFile(a) && calendarOk && (
        <MenuItem
          icon={<CalendarDays size={18} />}
          label={t('files:filesOpen.openHere')}
          hint={t('openwith.toCalendar')}
          onClick={run(() => void importIt())}
        />
      )}
      {isPicture(a) && (
        <MenuItem icon={<Image size={18} />} label={t('files:filesOpen.openHere')} onClick={run(onPreview)} />
      )}
      {outside && (
        <MenuItem
          icon={<Laptop size={18} />}
          label={
            defaultApp ? t('files:filesOpen.openIn', { app: defaultApp }) : t('files:filesOpen.openInDefault')
          }
          hint={t('files:filesOpen.onComputer')}
          onClick={run(() => inApp())}
        />
      )}
      {outside && apps.length > 1 && (
        <MenuItem
          icon={<AppWindow size={18} />}
          label={t('files:openwith.openWithMenu')}
          hint="›"
          onClick={() => setOpenWith(true)}
        />
      )}
    </Menu>
  )
}
