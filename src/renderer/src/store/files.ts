import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import type { DavFile } from '@renderer/lib/files'

// What Files shows for each server: where you are (a folder, Recent, Favorites, the shares, Whiteboards
// or a search) and what's there.

export type FilesPlace =
  | { kind: 'folder'; path: string }
  | { kind: 'recent' | 'favorites' | 'shared-with-you' | 'shared-by-you' | 'whiteboards' }
  | { kind: 'search'; query: string }

/** A file as Files lists it: for what you shared, who with */
export type FileRow = DavFile & { sharedWith?: string[] }

export interface FilesAccount {
  place: FilesPlace
  entries: FileRow[] | null
  error?: string
  /** The paths chosen (clicked, Shift- or Cmd-clicked) */
  selected: string[]
  /** The file whose sharing panel is open */
  sharing?: FileRow | null
}

export const useFiles = create<{ accounts: Record<string, FilesAccount> }>()(immer(() => ({ accounts: {} })))

export const filesOf = (accountId: string): FilesAccount =>
  useFiles.getState().accounts[accountId] ?? {
    place: { kind: 'folder', path: '/' },
    entries: null,
    selected: []
  }

export function updateFiles(accountId: string, fn: (f: FilesAccount) => void): void {
  useFiles.setState((s) => {
    s.accounts[accountId] ??= { place: { kind: 'folder', path: '/' }, entries: null, selected: [] }
    fn(s.accounts[accountId])
  })
}

export const samePlace = (a: FilesPlace, b: FilesPlace): boolean =>
  a.kind === b.kind &&
  (a.kind !== 'folder' || a.path === (b as { path: string }).path) &&
  (a.kind !== 'search' || a.query === (b as { query: string }).query)
