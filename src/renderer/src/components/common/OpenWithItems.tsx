import { useTranslation } from 'react-i18next'
import { AppWindow } from 'lucide-react'
import type { OpenApp } from '@shared/ipc'
import { MenuItem, MenuTitle } from './Menu'

// A menu's "Open with" list: the apps on this computer that open the file, as the system lists them (Files'
// file menu, a mail's attachment). The window names the app by its id only; main/open-with.ts checks it's
// one the system listed for the file's kind.

/** An app's icon from the system, or a plain one */
export function AppIcon({ app }: { app: OpenApp }) {
  return app.icon ? (
    <img className="open-with-icon" src={app.icon} alt="" width={18} height={18} />
  ) : (
    <AppWindow size={18} />
  )
}

/** The apps as menu items, the default one marked; picking one passes its id (undefined: the default app) */
export function OpenWithItems({
  apps,
  onPick
}: {
  apps: OpenApp[]
  onPick: (appId: string | undefined, app: OpenApp) => void
}) {
  const { t } = useTranslation('files')
  return (
    <>
      <MenuTitle>{t('openwith.openWith')}</MenuTitle>
      {apps.map((a) => (
        <MenuItem
          key={a.id}
          icon={<AppIcon app={a} />}
          label={a.name}
          hint={a.isDefault ? t('openwith.default') : undefined}
          onClick={() => onPick(a.isDefault ? undefined : a.id, a)}
        />
      ))}
    </>
  )
}
