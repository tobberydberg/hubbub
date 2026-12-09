import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { OpenApp, OutsideCopy, OutsideSave } from '@shared/ipc'
import { t } from '@renderer/i18n'
import { extensionOf } from '@renderer/lib/open-outside'
import { showToast } from '@renderer/store/app'
import { reloadFiles } from './file-browser'

// Files opened in this computer's own app for them (PowerPoint, Preview, …) rather than inside Hubbub,
// and their changes saved back to Nextcloud. The copy and the watching are the main process's
// (main/files-outside.ts); here the window opens files, and keeps the list of copies with changes to offer
// saving (see components/files/EditedCopies.tsx).

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/** The copies opened in other apps, as the main process tells */
export const useOutsideCopies = create<{ copies: OutsideCopy[] }>(() => ({ copies: [] }))

/** Follows the list of copies (from when the window starts); returns how to stop */
export function followOutsideCopies(): () => void {
  const set = (copies: OutsideCopy[]): void => useOutsideCopies.setState({ copies })
  void window.hubbub.filesOutside.list().then(set, () => undefined)
  return window.hubbub.filesOutside.onChange(set)
}

/**
 * Opens a file of yours in this computer's app for it (the one given, from `useApps`, else the default
 * app), from a copy whose changes can be saved back
 */
export async function openOnComputer(
  accountId: string,
  f: { path: string; name: string; mime?: string },
  appId?: string
): Promise<boolean> {
  showToast(t('files:filesOpen.opening', { name: f.name }))
  try {
    const opened = await window.hubbub.filesOutside.open(accountId, f.path, f.name, f.mime, appId)
    showToast(
      opened.edited
        ? t('files:filesOpen.reopenedEdited', { name: f.name })
        : opened.app
          ? t('files:filesOpen.opened', { name: f.name, app: opened.app })
          : t('files:filesOpen.openedDefault', { name: f.name })
    )
    return true
  } catch (err) {
    showToast(t('files:filesOpen.failed', { name: f.name, error: errorText(err) }), 'error')
    return false
  }
}

/** Saves a copy's changes to Nextcloud (as a new version, or as a copy next to the file); how it went */
export async function saveOutsideCopy(copy: OutsideCopy, asCopy = false): Promise<OutsideSave | null> {
  try {
    const result = await window.hubbub.filesOutside.save(copy.id, asCopy)
    if (result.status !== 'saved') return result
    // Files shows the new version (or the copy) when it's the folder there
    void reloadFiles(copy.accountId)
    showToast(
      result.savedAs
        ? t('files:filesOpen.savedAs', { name: result.savedAs })
        : t('files:filesOpen.saved', { name: copy.name })
    )
    return result
  } catch (err) {
    showToast(t('files:filesOpen.saveFailed', { name: copy.name, error: errorText(err) }), 'error')
    return null
  }
}

export function discardOutsideCopy(copy: OutsideCopy): void {
  void window.hubbub.filesOutside.discard(copy.id).catch(() => undefined)
}

const appNames = new Map<string, Promise<string | null>>()

/** The name of the app this computer opens a file in ("Keynote"), once known; null when it can't tell */
export function useDefaultApp(name: string | null | undefined): string | null {
  const ext = name ? extensionOf(name) : ''
  const [app, setApp] = useState<string | null>(null)
  useEffect(() => {
    if (!ext) return setApp(null)
    let current = true
    let asked = appNames.get(ext)
    if (!asked) {
      asked = window.hubbub.filesOutside.appName(ext).catch(() => null)
      appNames.set(ext, asked)
    }
    void asked.then((a) => current && setApp(a))
    return () => {
      current = false
    }
  }, [ext])
  return app
}

const appLists = new Map<string, Promise<OpenApp[]>>()

/** Lists the apps afresh (Settings opened: one may have been installed or taken away) */
export async function refreshAppLists(): Promise<void> {
  await window.hubbub.filesOutside.refreshApps().catch(() => undefined)
  appLists.clear()
}

/** The apps on this computer that open a file like this one, the default first; [] until known */
export function useApps(name: string | null | undefined, version = 0): OpenApp[] {
  const ext = name ? extensionOf(name) : ''
  const [apps, setApps] = useState<OpenApp[]>([])
  useEffect(() => {
    if (!ext) return setApps([])
    let current = true
    let asked = appLists.get(ext)
    if (!asked) {
      asked = window.hubbub.filesOutside.apps(ext).catch(() => [])
      appLists.set(ext, asked)
    }
    void asked.then((a) => current && setApps(a))
    return () => {
      current = false
    }
  }, [ext, version])
  return apps
}
