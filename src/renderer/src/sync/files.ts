import { t } from '@renderer/i18n'
import { talk } from '@renderer/api/talk'
import { parseEntries, type DavFile } from '@renderer/lib/files'
import { showToast, useApp } from '@renderer/store/app'
import { copyText } from './actions'

// Files in Nextcloud: links to them, public links for people outside, downloading them, and the files you
// changed lately.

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

/** Downloads a file of yours (by its path in your files) to the Downloads folder */
export async function downloadToComputer(accountId: string, path: string, name: string): Promise<void> {
  // How it goes shows in the downloads list, top right
  try {
    await window.hubbub.downloadFile(accountId, path, name)
  } catch (err) {
    if (/cancelled/.test(errorText(err))) return
    showToast(t('notices:files.downloadFailed', { name, error: errorText(err) }), 'error')
  }
}

/** Makes a public link to a file (anyone with the link can open it) and copies it */
export async function copyPublicLink(accountId: string, path: string): Promise<void> {
  try {
    const share = await talk(accountId).createPublicLink(`/${path.replace(/^\/+/, '')}`)
    await copyText(share.url, t('notices:files.publicLinkCopied'))
  } catch (err) {
    showToast(t('notices:files.publicLinkFailed', { error: errorText(err) }), 'error')
  }
}

export async function recentFiles(accountId: string, limit = 6): Promise<DavFile[]> {
  const userId = useApp.getState().accounts[accountId]?.info.userId ?? ''
  return parseEntries(await window.hubbub.recentFiles(accountId, limit), userId).filter((f) => !f.folder)
}
