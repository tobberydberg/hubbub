import { useEffect, useState } from 'react'
import { talk } from '@renderer/api/talk'
import { parseEntries, type DavFile } from '@renderer/lib/files'
import { showToast, useApp } from '@renderer/store/app'
import { copyText } from './actions'

// Files in Nextcloud: links to them, public links for people outside, opening them in Nextcloud Office,
// downloading them, and the files you changed lately.

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The file in Nextcloud Files (opens it in Office, Text or the viewer), for people who can see it */
export function fileLink(accountId: string, fileId: string): string {
  const server = useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''
  return `${server}/f/${encodeURIComponent(fileId)}`
}

/**
 * Opens a file (or another page of the server) in a Hubbub window, signed in to Nextcloud: documents
 * open in Text or Office right away. Links elsewhere open in the browser.
 */
export function openInNextcloud(accountId: string, link: string): void {
  void window.hubbub.app.openNextcloud(accountId, link)
}

/** The file in Nextcloud Office's editor, straight away (not the Files app first) */
export function officeLink(accountId: string, fileId: string): string {
  const server = useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''
  return `${server}/index.php/apps/richdocuments/index?fileId=${encodeURIComponent(fileId)}`
}

const officeTypes = new Map<string, Promise<Set<string> | null>>()

/** The file types Nextcloud Office opens on the server; null when it has no Nextcloud Office */
function officeTypesOf(accountId: string): Promise<Set<string> | null> {
  let types = officeTypes.get(accountId)
  if (!types) {
    types = talk(accountId)
      .officeTypes()
      .then((list) => (list ? new Set(list) : null))
      .catch(() => {
        officeTypes.delete(accountId) // asked again next time
        return null
      })
    officeTypes.set(accountId, types)
  }
  return types
}

/** Whether Nextcloud Office opens a file of this type, once the server said which it opens */
export function useOpensInOffice(accountId: string, mime: string | undefined): boolean {
  const [types, setTypes] = useState<Set<string> | null>(null)
  useEffect(() => {
    let alive = true
    void officeTypesOf(accountId).then((t) => alive && setTypes(t))
    return () => {
      alive = false
    }
  }, [accountId])
  return !!mime && !!types?.has(mime)
}

/** Downloads a file of yours (by its path in your files) to the Downloads folder */
export async function downloadToComputer(accountId: string, path: string, name: string): Promise<void> {
  showToast(`Downloading ${name}…`)
  try {
    const saved = await window.hubbub.downloadFile(accountId, path, name)
    const savedName = saved.split(/[\\/]/).pop() ?? name
    showToast(`${savedName} is in your Downloads folder`, 'info', {
      label: window.hubbub.platform === 'darwin' ? 'Show in Finder' : 'Show in folder',
      run: () => void window.hubbub.showDownloaded(saved)
    })
  } catch (err) {
    showToast(`${name} couldn’t be downloaded: ${errorText(err)}`, 'error')
  }
}

/** Makes a public link to a file (anyone with the link can open it) and copies it */
export async function copyPublicLink(accountId: string, path: string): Promise<void> {
  try {
    const share = await talk(accountId).createPublicLink(`/${path.replace(/^\/+/, '')}`)
    await copyText(share.url, 'Public link copied: anyone with it can open the file')
  } catch (err) {
    showToast(`No public link could be made: ${errorText(err)}`, 'error')
  }
}

export async function recentFiles(accountId: string, limit = 6): Promise<DavFile[]> {
  const userId = useApp.getState().accounts[accountId]?.info.userId ?? ''
  return parseEntries(await window.hubbub.recentFiles(accountId, limit), userId).filter((f) => !f.folder)
}
