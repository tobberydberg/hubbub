import { useEffect, useState } from 'react'
import { nextcloud } from '@renderer/api/nextcloud'
import { talk } from '@renderer/api/talk'
import { placeRhsIn, setApp as setAppState, useApp, type OfficeDocument } from '@renderer/store/app'
import { fileLink } from './files'

// Office documents (Word, Excel, PowerPoint and OpenDocument files) in an editor inside Hubbub's window,
// from whichever office app the server has: Nextcloud Office (Collabora Online), Euro-Office or ONLYOFFICE.
// Each is opened alone, as the mobile apps open it (Nextcloud's Direct Editing), where the app offers that;
// else its own page. Without an office app, a document can be opened in the browser or downloaded.

export type OfficeAppId = 'richdocuments' | 'eurooffice' | 'onlyoffice'

export interface OfficeApp {
  id: OfficeAppId
  name: string
  /** The file types it opens */
  mimes: Set<string>
  /** It opens a file in its editor alone (Direct Editing) */
  direct: boolean
}

/** The office apps Hubbub knows, in the order it prefers them when the server has more than one */
const APPS: { id: OfficeAppId; name: string; page: (fileId: string) => string }[] = [
  {
    id: 'richdocuments',
    name: 'Nextcloud Office',
    page: (id) => `/index.php/apps/richdocuments/index?fileId=${encodeURIComponent(id)}`
  },
  {
    id: 'eurooffice',
    name: 'Euro-Office',
    page: (id) => `/index.php/apps/eurooffice/${encodeURIComponent(id)}`
  },
  {
    id: 'onlyoffice',
    name: 'ONLYOFFICE',
    page: (id) => `/index.php/apps/onlyoffice/${encodeURIComponent(id)}`
  }
]

/** Office documents by their ending, for telling one apart without an office app on the server */
const OFFICE_ENDINGS =
  /\.(docx?|dotx?|docm|odt|ott|rtf|xlsx?|xltx?|xlsm|ods|ots|pptx?|potx?|ppsx?|pptm|odp|otp|odg)$/i

const OFFICE_MIMES =
  /^application\/(vnd\.openxmlformats-officedocument|vnd\.oasis\.opendocument\.(text|spreadsheet|presentation|graphics)|vnd\.ms-(excel|powerpoint|word)|msword|rtf)/

/** Whether a file is an office document (a text document, a spreadsheet or a presentation) */
export const isOfficeDocument = (f: { name: string; mime?: string }): boolean =>
  OFFICE_ENDINGS.test(f.name) || (!!f.mime && OFFICE_MIMES.test(f.mime))

const known = new Map<string, Promise<OfficeApp[]>>()

/** The server's office apps, best first; none when it has none */
export function officeApps(accountId: string): Promise<OfficeApp[]> {
  let apps = known.get(accountId)
  if (!apps) {
    apps = findApps(accountId).catch(() => {
      known.delete(accountId) // asked again next time
      return []
    })
    known.set(accountId, apps)
  }
  return apps
}

async function findApps(accountId: string): Promise<OfficeApp[]> {
  const [editors, richdocuments] = await Promise.all([
    nextcloud(accountId)
      .directEditors()
      .catch(() => []),
    talk(accountId)
      .officeTypes()
      .catch(() => null)
  ])
  const found: OfficeApp[] = []
  for (const app of APPS) {
    const editor = editors.find((e) => e.id === app.id)
    const mimes = new Set([...(editor?.mimetypes ?? []), ...(editor?.optionalMimetypes ?? [])])
    if (app.id === 'richdocuments') for (const m of richdocuments ?? []) mimes.add(m)
    if (!mimes.size) continue
    found.push({ id: app.id, name: app.name, mimes, direct: !!editor })
  }
  return found
}

/** The office app that opens a file, if the server has one for it */
export async function officeAppFor(
  accountId: string,
  f: { name: string; mime?: string }
): Promise<OfficeApp | null> {
  return chooseOfficeApp(await officeApps(accountId), f)
}

/**
 * Of the server's office apps (best first), the one for a file: the first that says it opens its type, else
 * the first for a document whose type the server didn't say (by its ending)
 */
export function chooseOfficeApp(apps: OfficeApp[], f: { name: string; mime?: string }): OfficeApp | null {
  const byType = f.mime ? apps.find((a) => a.mimes.has(f.mime!)) : undefined
  if (byType) return byType
  const known = !!f.mime && f.mime !== 'application/octet-stream'
  return !known && isOfficeDocument(f) ? (apps[0] ?? null) : null
}

/** Opens an office document in the middle of Hubbub's window, in the server's office app */
export function openOfficeDocument(accountId: string, doc: OfficeDocument): void {
  setAppState((s) => {
    const a = s.accounts[accountId]
    if (!a) return
    s.activeAccountId = accountId
    a.office = { ...doc, back: a.view === 'office' ? a.office?.back : a.view }
    a.view = 'office'
    placeRhsIn(s)
    s.rhs = null
  })
}

/** Closes the document (which saves it and lets go of it), back to where it was opened from */
export function closeOfficeDocument(accountId: string): void {
  setAppState((s) => {
    const a = s.accounts[accountId]
    if (!a || a.view !== 'office') return
    a.view = a.office?.back ?? 'files'
    placeRhsIn(s)
  })
}

/**
 * The page of a document in its office app: the editor alone (a page address that works once) where the
 * app has that, else the app's own page; null when the server has no office app for it
 */
export async function officeEditorUrl(
  accountId: string,
  doc: OfficeDocument
): Promise<{ url: string; app: OfficeApp } | null> {
  const app = await officeAppFor(accountId, doc)
  if (!app) return null
  if (app.direct) {
    try {
      // By its id: a file shared with you is wherever it shows up in your files
      return { url: await nextcloud(accountId).directEditing('/', app.id, doc.fileId), app }
    } catch {
      // Its own page instead
    }
  }
  const server = useApp.getState().accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? ''
  return { url: `${server}${APPS.find((a) => a.id === app.id)!.page(doc.fileId)}`, app }
}

/** The document's page on the web, in the default browser */
export function openDocumentInBrowser(accountId: string, fileId: string): void {
  void window.hubbub.app.openExternal(fileLink(accountId, fileId))
}

/** The office app that opens a file, once the server said which it has (null: none, or not a document) */
export function useOfficeApp(accountId: string, f: { name: string; mime?: string } | null): OfficeApp | null {
  const [app, setApp] = useState<OfficeApp | null>(null)
  const name = f?.name
  const mime = f?.mime
  useEffect(() => {
    if (!name) return setApp(null)
    let alive = true
    void officeAppFor(accountId, { name, mime }).then((a) => alive && setApp(a))
    return () => {
      alive = false
    }
  }, [accountId, name, mime])
  return app
}
