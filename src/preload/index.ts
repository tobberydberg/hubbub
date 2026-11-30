import { contextBridge, ipcRenderer } from 'electron'
import type { HubbubApi, MenuCommand, UpdateStatus } from '@shared/ipc'

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

const api: HubbubApi = {
  platform: process.platform,
  accounts: {
    list: () => invoke('accounts:list'),
    startLogin: (serverUrl) => invoke('accounts:startLogin', serverUrl),
    completeLogin: (flowId, label) => invoke('accounts:completeLogin', flowId, label),
    cancelLogin: (flowId) => invoke('accounts:cancelLogin', flowId),
    addWithAppPassword: (url, login, pw, label) =>
      invoke('accounts:addWithAppPassword', url, login, pw, label),
    update: (id, patch) => invoke('accounts:update', id, patch),
    reorder: (ids) => invoke('accounts:reorder', ids),
    remove: (id) => invoke('accounts:remove', id),
    addEmail: (id, email, password) => invoke('accounts:addEmail', id, email, password)
  },
  ocs: (req) => invoke('ocs:request', req),
  abortRequest: (requestId) => invoke('ocs:abort', requestId),
  upload: (req) => invoke('dav:upload', req),
  downloadFile: (accountId, remotePath, name) => invoke('files:download', accountId, remotePath, name),
  showDownloaded: (path) => invoke('files:showDownloaded', path),
  calendars: (accountId) => invoke('dav:calendars', accountId),
  roomAvatar: (accountId, token, data, type) => invoke('talk:roomAvatar', accountId, token, data, type),
  mailInvitationAttachment: (accountId, ics) => invoke('mail:invitationAttachment', accountId, ics),
  bookingPage: (accountId, token) => invoke('dav:bookingPage', accountId, token),
  setCalendarColor: (accountId, href, color) => invoke('dav:calendarColor', accountId, href, color),
  folder: (accountId, path) => invoke('dav:folder', accountId, path),
  exportCalendar: (accountId, href, name) => invoke('dav:export', accountId, href, name),
  openIcsFile: () => invoke('files:openIcs'),
  imap: {
    get: (accountId) => invoke('imap:get', accountId),
    set: (accountId, settings, password) => invoke('imap:set', accountId, settings, password),
    remove: (accountId) => invoke('imap:remove', accountId),
    test: (accountId, settings, password) => invoke('imap:test', accountId, settings, password),
    invitations: (accountId, opts) => invoke('imap:invitations', accountId, opts)
  },
  calendarSources: {
    list: () => invoke('sources:list'),
    test: (input) => invoke('sources:test', input),
    save: (input) => invoke('sources:save', input),
    remove: (id) => invoke('sources:remove', id),
    feed: (id, tag) => invoke('sources:feed', id, tag),
    calendars: (id) => invoke('sources:calendars', id),
    events: (id, href, start, end) => invoke('sources:events', id, href, start, end)
  },
  addressBooks: (accountId) => invoke('dav:addressbooks', accountId),
  contacts: (accountId, href) => invoke('dav:contacts', accountId, href),
  calendarTasks: (accountId, href) => invoke('dav:tasks', accountId, href),
  calendarRooms: (accountId) => invoke('dav:rooms', accountId),
  makeTaskList: (accountId, name) => invoke('dav:makeTaskList', accountId, name),
  recentFiles: (accountId, limit) => invoke('dav:recent', accountId, limit),
  freeBusy: (accountId, organizer, attendees, start, end) =>
    invoke('dav:freebusy', accountId, organizer, attendees, start, end),
  calendarEvents: (accountId, href, start, end, unanswered) =>
    invoke('dav:events', accountId, href, start, end, unanswered),
  calendarFindByUid: (accountId, calendarHref, uid) => invoke('dav:findByUid', accountId, calendarHref, uid),
  calendarObject: (accountId, req) => invoke('dav:object', accountId, req),
  calendarAddresses: (accountId, userId) => invoke('dav:addresses', accountId, userId),
  app: {
    version: () => invoke('app:version'),
    openExternal: (url) => invoke('app:openExternal', url),
    openNextcloud: (accountId, url) => invoke('app:openNextcloud', accountId, url),
    focusWindow: () => invoke('app:focusWindow'),
    idleSeconds: () => invoke('app:idleSeconds'),
    takeDeepLinks: () => invoke('app:takeDeepLinks'),
    onDeepLink: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on('app:deepLink', listener)
      return () => ipcRenderer.removeListener('app:deepLink', listener)
    },
    setBadge: (count, mention) => invoke('app:setBadge', count, mention),
    onMenuCommand: (cb) => {
      const listener = (_: unknown, cmd: MenuCommand): void => cb(cmd)
      ipcRenderer.on('menu:command', listener)
      return () => ipcRenderer.removeListener('menu:command', listener)
    },
    getSettings: () => invoke('app:getSettings'),
    setSettings: (patch) => invoke('app:setSettings', patch)
  },
  certificates: {
    rejected: (url) => invoke('certs:rejected', url),
    trust: (host, fingerprint) => invoke('certs:trust', host, fingerprint),
    list: () => invoke('certs:list'),
    remove: (host) => invoke('certs:remove', host)
  },
  calls: {
    mediaAccess: (kind) => invoke('calls:mediaAccess', kind),
    setActive: (active) => invoke('calls:setActive', active),
    onHangup: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on('calls:hangup', listener)
      return () => ipcRenderer.removeListener('calls:hangup', listener)
    },
    screenSources: () => invoke('calls:screenSources'),
    chooseScreen: (id) => invoke('calls:chooseScreen', id),
    screenAccess: () => invoke('calls:screenAccess'),
    openScreenSettings: () => invoke('calls:openScreenSettings')
  },
  notify: {
    show: (id, opts) => invoke('notify:show', id, opts),
    onClick: (cb) => {
      const listener = (_e: unknown, id: string): void => cb(id)
      ipcRenderer.on('notify:click', listener)
      return () => ipcRenderer.removeListener('notify:click', listener)
    },
    openSettings: () => invoke('notify:openSettings')
  },
  push: {
    start: (accountId, url) => invoke('push:start', accountId, url),
    stop: (accountId) => invoke('push:stop', accountId),
    onEvent: (cb) => {
      const listener = (_e: unknown, accountId: string, type: Parameters<typeof cb>[1]): void =>
        cb(accountId, type)
      ipcRenderer.on('push:event', listener)
      return () => ipcRenderer.removeListener('push:event', listener)
    }
  },
  updates: {
    check: () => invoke('updates:check'),
    install: () => invoke('updates:install'),
    onStatus: (cb) => {
      const listener = (_: unknown, s: UpdateStatus): void => cb(s)
      ipcRenderer.on('updates:status', listener)
      return () => ipcRenderer.removeListener('updates:status', listener)
    }
  }
}

contextBridge.exposeInMainWorld('hubbub', api)
