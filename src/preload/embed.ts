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
