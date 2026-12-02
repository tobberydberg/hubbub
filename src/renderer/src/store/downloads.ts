import { create } from 'zustand'
import type { DownloadItem } from '@shared/ipc'

// The downloads list, as the main process keeps it (and sends whenever it changes)

export const useDownloads = create<{ items: DownloadItem[] }>()(() => ({ items: [] }))

export function startDownloads(): void {
  void window.hubbub.downloads.list().then((items) => useDownloads.setState({ items }))
  window.hubbub.downloads.onChange((items) => useDownloads.setState({ items }))
}
