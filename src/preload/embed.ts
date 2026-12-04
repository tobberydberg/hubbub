import { contextBridge, ipcRenderer } from 'electron'

// Pages of the server shown inside Hubbub's window. Nextcloud Text's editor, opened alone as the mobile
// apps open it, talks to the app the way it talks to them: Hubbub asks it to close (it saves, and ends
// its session, so the file isn't left held), and it says when it has.

const tell = (message: string) => (): void => ipcRenderer.send('embed:message', message)

contextBridge.exposeInMainWorld('DirectEditingMobileInterface', {
  loading: tell('loading'),
  loaded: tell('loaded'),
  close: tell('close'),
  reload: tell('reload'),
  share: () => undefined
})

// Shown in light or dark colors as the app asks (a note's paper, a whiteboard), whatever the user chose on
// the server: the page's body says Nextcloud's light or dark theme is on (the theme's colors are in the page
// already, for its attribute), as soon as it's there and before the page's own scripts read it
type Theme = 'light' | 'dark'

// The page's document (the preloads are built without the DOM's types)
interface Element {
  getAttributeNames(): string[]
  removeAttribute(name: string): void
  setAttribute(name: string, value: string): void
}
const page = globalThis as unknown as {
  document: { body: Element | null; documentElement: { style: { colorScheme: string } } }
  MutationObserver: new (fn: () => void) => {
    observe(target: unknown, options: object): void
    disconnect(): void
  }
}

function applyTheme(theme: Theme): void {
  const body = page.document.body
  if (!body) return
  for (const name of body.getAttributeNames()) if (name.startsWith('data-theme-')) body.removeAttribute(name)
  body.setAttribute(`data-theme-${theme}`, '')
  body.setAttribute('data-themes', theme)
  page.document.documentElement.style.colorScheme = theme
}

function themeWhenReady(theme: Theme): void {
  if (page.document.body) return applyTheme(theme)
  const watch = new page.MutationObserver(() => {
    if (!page.document.body) return
    watch.disconnect()
    applyTheme(theme)
  })
  watch.observe(page.document, { childList: true, subtree: true })
}

const asked = ipcRenderer.sendSync('embed:theme') as Theme | null
if (asked) themeWhenReady(asked)
ipcRenderer.on('embed:theme', (_e, theme: Theme) => themeWhenReady(theme))
