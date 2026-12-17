import { contextBridge, ipcRenderer } from 'electron'
import type {
  DownloadItem,
  HubbubApi,
  OutsideCopy,
  MenuBarAction,
  MenuCommand,
  SystemResumeReason,
  UpdateStatus,
  UploadProgress
} from '@shared/ipc'
import type { MailLabelProgress } from '@shared/mail'

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

const api: HubbubApi = {
  platform: process.platform,
  offline: {
    get: (accountId, bucket, key) => invoke('offline:get', accountId, bucket, key),
    put: (accountId, bucket, key, value, date) => invoke('offline:put', accountId, bucket, key, value, date),
    keys: (accountId, bucket) => invoke('offline:keys', accountId, bucket),
    remove: (accountId, bucket, key) => invoke('offline:remove', accountId, bucket, key),
    prune: (accountId, bucket, before, strict) => invoke('offline:prune', accountId, bucket, before, strict),
    usage: (accountId) => invoke('offline:usage', accountId),
    limits: (limits) => invoke('offline:limits', limits),
    clearKinds: (accountId, buckets) => invoke('offline:clearKinds', accountId, buckets),
    find: (accountId, bucket, keys, words, field) =>
      invoke('offline:find', accountId, bucket, keys, words, field)
  },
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
  onUploadProgress: (cb) => {
    const listener = (_: unknown, p: UploadProgress): void => cb(p)
    ipcRenderer.on('upload:progress', listener)
    return () => ipcRenderer.removeListener('upload:progress', listener)
  },
  cancelUpload: (id) => invoke('upload:cancel', id),
  chatOutbox: {
    keep: (accountId, id, name, data) => invoke('chatOutbox:keep', accountId, id, name, data),
    read: (accountId, id, name) => invoke('chatOutbox:read', accountId, id, name),
    drop: (accountId, id) => invoke('chatOutbox:drop', accountId, id),
    keepOnly: (accountId, ids) => invoke('chatOutbox:keepOnly', accountId, ids)
  },
  downloadFile: (accountId, remotePath, name) => invoke('files:download', accountId, remotePath, name),
  showDownloaded: (path) => invoke('files:showDownloaded', path),
  downloads: {
    list: () => invoke('downloads:list'),
    cancel: (id) => invoke('downloads:cancel', id),
    forget: (ids) => invoke('downloads:forget', ids),
    open: (id) => invoke('downloads:open', id),
    show: (id) => invoke('downloads:show', id),
    openFolder: () => invoke('downloads:openFolder'),
    onChange: (cb) => {
      const listener = (_: unknown, items: DownloadItem[]): void => cb(items)
      ipcRenderer.on('downloads:changed', listener)
      return () => ipcRenderer.removeListener('downloads:changed', listener)
    }
  },
  filesOutside: {
    open: (accountId, remotePath, name, mime, appId) =>
      invoke('filesOutside:open', accountId, remotePath, name, mime, appId),
    list: () => invoke('filesOutside:list'),
    save: (id, asCopy) => invoke('filesOutside:save', id, asCopy),
    discard: (id) => invoke('filesOutside:discard', id),
    appName: (ext) => invoke('filesOutside:appName', ext),
    apps: (ext) => invoke('filesOutside:apps', ext),
    refreshApps: () => invoke('filesOutside:refreshApps'),
    onChange: (cb) => {
      const listener = (_: unknown, copies: OutsideCopy[]): void => cb(copies)
      ipcRenderer.on('filesOutside:changed', listener)
      return () => ipcRenderer.removeListener('filesOutside:changed', listener)
    }
  },
  calendars: (accountId) => invoke('dav:calendars', accountId),
  roomAvatar: (accountId, token, data, type) => invoke('talk:roomAvatar', accountId, token, data, type),
  mailInvitationAttachment: (accountId, ics) => invoke('mail:invitationAttachment', accountId, ics),
  deckAttachments: {
    upload: (accountId, card, name, data, type) =>
      invoke('deck:attachmentUpload', accountId, card, name, data, type),
    download: (accountId, card, type, id, name) =>
      invoke('deck:attachmentDownload', accountId, card, type, id, name)
  },
  bookingPage: (accountId, token) => invoke('dav:bookingPage', accountId, token),
  setCalendarColor: (accountId, href, color) => invoke('dav:calendarColor', accountId, href, color),
  folder: (accountId, path) => invoke('dav:folder', accountId, path),
  exportCalendar: (accountId, href, name) => invoke('dav:export', accountId, href, name),
  openIcsFile: () => invoke('files:openIcs'),
  imap: {
    get: (accountId) => invoke('imap:get', accountId),
    set: (accountId, settings, password, smtpPassword) =>
      invoke('imap:set', accountId, settings, password, smtpPassword),
    remove: (accountId) => invoke('imap:remove', accountId),
    test: (accountId, settings, password) => invoke('imap:test', accountId, settings, password),
    invitations: (accountId, opts) => invoke('imap:invitations', accountId, opts),
    senders: (accountId, opts) => invoke('imap:senders', accountId, opts),
    sieveScripts: (accountId, server) => invoke('sieve:get', accountId, server),
    saveSieveScript: (accountId, script, server) => invoke('sieve:put', accountId, script, server)
  },
  microsoft: {
    list: () => invoke('ms:list'),
    builtInClientId: () => invoke('ms:builtInClientId'),
    signIn: (input) => invoke('ms:signIn', input),
    cancelSignIn: () => invoke('ms:cancelSignIn'),
    update: (id, patch) => invoke('ms:update', id, patch),
    remove: (id) => invoke('ms:remove', id),
    graph: (id, req) => invoke('ms:graph', id, req),
    photo: (id, userId) => invoke('ms:photo', id, userId),
    sendMail: (id, hostAccountId, mail) => invoke('ms:sendMail', id, hostAccountId, mail),
    saveDraft: (id, hostAccountId, mail, replaces) =>
      invoke('ms:saveDraft', id, hostAccountId, mail, replaces),
    onChanged: (cb) => {
      const fn = (_e: Electron.IpcRendererEvent, list: Parameters<typeof cb>[0]): void => cb(list)
      ipcRenderer.on('ms:changed', fn)
      return () => ipcRenderer.removeListener('ms:changed', fn)
    }
  },
  mail: {
    folders: (accountId) => invoke('mail:folders', accountId),
    list: (accountId, folder, opts) => invoke('mail:list', accountId, folder, opts),
    thread: (accountId, folder, uid) => invoke('mail:thread', accountId, folder, uid),
    body: (accountId, source, opts) => invoke('mail:body', accountId, source, opts),
    source: (accountId, source) => invoke('mail:source', accountId, source),
    saveEml: (accountId, source, name) => invoke('mail:saveEml', accountId, source, name),
    attachment: ((key: string, id: string, to: 'data' | 'downloads') =>
      invoke('mail:attachment', key, id, to)) as HubbubApi['mail']['attachment'],
    openAttachment: (key, id, appId) => invoke('mail:openAttachment', key, id, appId),
    keepFiles: (accountId, bodyKey, key, ids, date) =>
      invoke('mail:keepFiles', accountId, bodyKey, key, ids, date),
    restoreFiles: (accountId, bodyKey, ids) => invoke('mail:restoreFiles', accountId, bodyKey, ids),
    outboxKeep: (accountId, id, mail) => invoke('mail:outboxKeep', accountId, id, mail),
    outboxSend: (accountId, id) => invoke('mail:outboxSend', accountId, id),
    outboxOpen: (accountId, id) => invoke('mail:outboxOpen', accountId, id),
    outboxDrop: (accountId, id) => invoke('mail:outboxDrop', accountId, id),
    setFlags: (accountId, folder, uids, change) => invoke('mail:setFlags', accountId, folder, uids, change),
    move: (accountId, folder, uids, to) => invoke('mail:move', accountId, folder, uids, to),
    copy: (accountId, folder, uids, to) => invoke('mail:copy', accountId, folder, uids, to),
    remove: (accountId, folder, uids) => invoke('mail:remove', accountId, folder, uids),
    find: (accountId, folder, messageIds) => invoke('mail:find', accountId, folder, messageIds),
    createFolder: (accountId, path) => invoke('mail:createFolder', accountId, path),
    renameFolder: (accountId, path, to) => invoke('mail:renameFolder', accountId, path, to),
    deleteFolder: (accountId, path) => invoke('mail:deleteFolder', accountId, path),
    markAllRead: (accountId, folder) => invoke('mail:markAllRead', accountId, folder),
    emptyFolder: (accountId, folder) => invoke('mail:emptyFolder', accountId, folder),
    send: (accountId, mail) => invoke('mail:send', accountId, mail),
    saveDraft: (accountId, mail, replaces) => invoke('mail:saveDraft', accountId, mail, replaces),
    schedule: (accountId, mail, sendAt) => invoke('mail:schedule', accountId, mail, sendAt),
    scheduled: (accountId) => invoke('mail:scheduled', accountId),
    scheduledAction: (id, action) => invoke('mail:scheduledAction', id, action),
    snooze: (accountId, folder, uids, until) => invoke('mail:snooze', accountId, folder, uids, until),
    unsnooze: (accountId, uids) => invoke('mail:unsnooze', accountId, uids),
    snoozed: (accountId) => invoke('mail:snoozed', accountId),
    sendReceipt: (accountId, source, from) => invoke('mail:sendReceipt', accountId, source, from),
    unsubscribe: (url) => invoke('mail:unsubscribe', url),
    signaturePicture: (url) => invoke('mail:signaturePicture', url),
    ncUpload: (accountId, file) => invoke('mail:ncUpload', accountId, file),
    saveToNextcloud: (accountId, key, id, folder) =>
      invoke('mail:saveToNextcloud', accountId, key, id, folder),
    discover: (email) => invoke('mail:discover', email),
    presetServer: () => invoke('mail:presetServer'),
    forgetAdded: (accountId) => invoke('mail:forgetAdded', accountId),
    testSmtp: (accountId, smtp, password, mailUsername) =>
      invoke('mail:testSmtp', accountId, smtp, password, mailUsername),
    onChanged: (cb) => {
      const listener = (_: unknown, accountId: string): void => cb(accountId)
      ipcRenderer.on('mail:changed', listener)
      return () => ipcRenderer.removeListener('mail:changed', listener)
    },
    smtpSize: (accountId) => invoke('mail:smtpSize', accountId),
    onSendProgress: (cb) => {
      const listener = (_: unknown, p: { sent: number; total: number }): void => cb(p)
      ipcRenderer.on('mail:sendProgress', listener)
      return () => ipcRenderer.removeListener('mail:sendProgress', listener)
    },
    labels: (accountId) => invoke('mail:labels', accountId),
    setLabelColors: (accountId, change) => invoke('mail:setLabelColors', accountId, change),
    labelCount: (accountId, keyword) => invoke('mail:labelCount', accountId, keyword),
    relabel: (accountId, from, to, job) => invoke('mail:relabel', accountId, from, to, job),
    labelRead: (accountId, keyword) => invoke('mail:labelRead', accountId, keyword),
    onLabelProgress: (cb) => {
      const listener = (_: unknown, p: MailLabelProgress): void => cb(p)
      ipcRenderer.on('mail:labelProgress', listener)
      return () => ipcRenderer.removeListener('mail:labelProgress', listener)
    },
    quota: (accountId) => invoke('mail:quota', accountId),
    ncTags: (accountId) => invoke('mail:ncTags', accountId)
  },
  mailKeys: {
    list: () => invoke('mailKeys:list'),
    import: (files, password, mine, keep) => invoke('mailKeys:import', files, password, mine, keep),
    unlock: (id, passphrase) => invoke('mailKeys:unlock', id, passphrase),
    forgetPassphrases: () => invoke('mailKeys:forgetPassphrases'),
    setProtection: (id, passphrase, keep) => invoke('mailKeys:setProtection', id, passphrase, keep),
    lookup: (email, sources) => invoke('mailKeys:lookup', email, sources),
    keepFound: (armored, email) => invoke('mailKeys:keepFound', armored, email),
    uploadToNextcloud: (accountId, from) => invoke('mailKeys:uploadToNextcloud', accountId, from),
    remove: (id) => invoke('mailKeys:remove', id),
    exportPublic: (id) => invoke('mailKeys:exportPublic', id),
    status: (from, recipients) => invoke('mailKeys:status', from, recipients),
    keepSigner: (signerData, email) => invoke('mailKeys:keepSigner', signerData, email),
    keepAutocrypt: (accountId, source) => invoke('mailKeys:keepAutocrypt', accountId, source)
  },
  meetingPasswords: {
    available: () => invoke('meetingPw:available'),
    list: (accountId) => invoke('meetingPw:list', accountId),
    get: (accountId, token) => invoke('meetingPw:get', accountId, token),
    keep: (accountId, token, password, invite) =>
      invoke('meetingPw:keep', accountId, token, password, invite),
    setInvite: (accountId, token, invite) => invoke('meetingPw:setInvite', accountId, token, invite),
    forget: (accountId, token, elsewhere) => invoke('meetingPw:forget', accountId, token, !!elsewhere)
  },
  mailtoHandler: {
    get: () => invoke('mailto:get'),
    set: (on) => invoke('mailto:set', on)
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
  contacts: (accountId, href, uid, listOnly) => invoke('dav:contacts', accountId, href, uid, listOnly),
  calendarTasks: (accountId, href, withDone) => invoke('dav:tasks', accountId, href, !!withDone),
  renameCalendar: (accountId, href, name) => invoke('dav:renameCalendar', accountId, href, name),
  deleteCalendar: (accountId, href) => invoke('dav:deleteCalendar', accountId, href),
  shareCalendar: (accountId, href, change) => invoke('dav:shareCalendar', accountId, href, change),
  publishCalendar: (accountId, href, publish) => invoke('dav:publishCalendar', accountId, href, publish),
  calendarRooms: (accountId) => invoke('dav:rooms', accountId),
  searchPlaces: (query, language) => invoke('places:search', query, language),
  makeTaskList: (accountId, name, color) => invoke('dav:makeTaskList', accountId, name, color),
  makeCalendar: (accountId, name, color) => invoke('dav:makeCalendar', accountId, name, color),
  recentFiles: (accountId, limit) => invoke('dav:recent', accountId, limit),
  filesList: (accountId, path) => invoke('files:list', accountId, path),
  filesFavorites: (accountId) => invoke('files:favorites', accountId),
  saveContact: (accountId, req) => invoke('dav:card', accountId, req),
  filesSearch: (accountId, query) => invoke('files:search', accountId, query),
  filesChange: (accountId, change) => invoke('files:change', accountId, change),
  filesText: (accountId, req) => invoke('files:text', accountId, req),
  preview: {
    read: (accountId, path, max) => invoke('preview:read', accountId, path, max),
    mail: (data) => invoke('preview:mail', data),
    safeHtml: (html) => invoke('preview:safeHtml', html)
  },
  embed: {
    show: (id, accountId, url, bounds, where, theme) =>
      invoke('embed:show', id, accountId, url, bounds, where, theme),
    place: (id, bounds) => invoke('embed:place', id, bounds),
    theme: (id, theme) => invoke('embed:theme', id, theme),
    reload: (id) => invoke('embed:reload', id),
    snapshot: (id) => invoke('embed:snapshot', id),
    onClosed: (cb) => {
      const listener = (_: unknown, id: string): void => cb(id)
      ipcRenderer.on('embed:closed', listener)
      return () => ipcRenderer.removeListener('embed:closed', listener)
    },
    close: (id) => invoke('embed:close', id),
    focus: (id) => invoke('embed:focus', id),
    onLeft: (cb) => {
      const listener = (_: unknown, id: string, back: boolean): void => cb(id, back)
      ipcRenderer.on('embed:left', listener)
      return () => ipcRenderer.removeListener('embed:left', listener)
    }
  },
  freeBusy: (accountId, organizer, attendees, start, end) =>
    invoke('dav:freebusy', accountId, organizer, attendees, start, end),
  calendarEvents: (accountId, href, start, end, meetings) =>
    invoke('dav:events', accountId, href, start, end, meetings),
  calendarFindByUid: (accountId, calendarHref, uid) => invoke('dav:findByUid', accountId, calendarHref, uid),
  calendarObject: (accountId, req) => invoke('dav:object', accountId, req),
  calendarTrashed: (accountId, uid) => invoke('dav:trashed', accountId, uid),
  calendarAddresses: (accountId, userId) => invoke('dav:addresses', accountId, userId),
  app: {
    version: () => invoke('app:version'),
    openExternal: (url) => invoke('app:openExternal', url),
    copyText: (text) => invoke('app:copyText', text),
    pastePlain: () => invoke('app:pastePlain'),
    openNextcloud: (accountId, url) => invoke('app:openNextcloud', accountId, url),
    focusWindow: (where) => invoke('app:focusWindow', where),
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
    setSettings: (patch) => invoke('app:setSettings', patch),
    setMenuBar: (state) => invoke('app:setMenuBar', state),
    onMenuBarAction: (cb) => {
      const listener = (_: unknown, action: MenuBarAction): void => cb(action)
      ipcRenderer.on('menuBar:action', listener)
      return () => ipcRenderer.removeListener('menuBar:action', listener)
    },
    onSystemResume: (cb) => {
      const listener = (_: unknown, reason: SystemResumeReason): void => cb(reason)
      ipcRenderer.on('system:resume', listener)
      return () => ipcRenderer.removeListener('system:resume', listener)
    }
  },
  diagnostics: {
    log: (level, text) => ipcRenderer.send('log:write', level, text),
    export: (options) => invoke('diagnostics:export', options),
    openLogFolder: () => invoke('diagnostics:openLogs'),
    testing: !!process.env.HUBBUB_SCREENSHOT_JS,
    secretProtection: () => invoke('diagnostics:secretProtection')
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
    onAction: (cb) => {
      const listener = (_e: unknown, id: string, index: number): void => cb(id, index)
      ipcRenderer.on('notify:action', listener)
      return () => ipcRenderer.removeListener('notify:action', listener)
    },
    close: (tag) => invoke('notify:close', tag),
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
