import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { useMailWindows } from '@renderer/store/mail-windows'
import { composeNextInWindow, forward, reply } from '@renderer/sync/mail'
import { closeMessageWindow, windowShown } from '@renderer/sync/mail-window'
import { adoptStyles } from '../calls/CallPopout'
import { PortalDocument } from '../common/Menu'
import { Toast } from '../common/Toast'
import { MailReader } from './MailReader'
import { ReaderOpsContext, windowOps } from './reader-ops'

// Messages read in windows of their own (double-click a message in Mail's list; any message opened when the
// reader is off): one window each, drawn by this page through a portal like the composer's windows, with
// Mail's reader in it. Reply, Reply all and Forward (R, A, F) open the composer in a window of its own;
// Esc or closing the window closes it.

/** The start of a message window's frame name (main process: message-window.ts) */
const FRAME_NAME = 'hubbub-message-'

export function MessageWindows() {
  const ids = useMailWindows(useShallow((s) => s.windows.map((w) => w.id)))
  return (
    <>
      {ids.map((id) => (
        <MessageWindowView key={id} id={id} />
      ))}
    </>
  )
}

function MessageWindowView({ id }: { id: string }) {
  const { t } = useTranslation('mail')
  const [win, setWin] = useState<Window | null>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const accountId = useMailWindows((s) => s.windows.find((w) => w.id === id)?.accountId ?? '')
  const focus = useMailWindows((s) => s.windows.find((w) => w.id === id)?.focus ?? 0)
  const subject = useMailWindows((s) => {
    const list = s.windows.find((w) => w.id === id)?.open.messages
    return list?.[list.length - 1]?.subject ?? ''
  })
  const [ops] = useState(() => windowOps(id))

  useEffect(() => {
    const w = window.open('about:blank', `${FRAME_NAME}${id}`)
    if (!w) {
      closeMessageWindow(id)
      return
    }
    const doc = w.document
    adoptStyles(doc)
    doc.body.className = 'compose-window-body message-window-body'
    const el = doc.createElement('div')
    el.className = 'compose-window-root message-window-root'
    doc.body.appendChild(el)
    // The theme follows Hubbub's while the window is open
    const root = document.documentElement
    const sync = (): void => {
      doc.documentElement.setAttribute('style', root.getAttribute('style') ?? '')
      if (root.dataset.dark) doc.documentElement.dataset.dark = root.dataset.dark
      else delete doc.documentElement.dataset.dark
    }
    sync()
    const theme = new MutationObserver(sync)
    theme.observe(root, { attributes: true, attributeFilter: ['style', 'data-dark'] })
    let closing = false
    const onClose = (): void => {
      if (!closing) closeMessageWindow(id)
    }
    w.addEventListener('pagehide', onClose)
    windowShown(id, doc)
    setWin(w)
    setContainer(el)
    w.focus()
    return () => {
      closing = true
      theme.disconnect()
      w.removeEventListener('pagehide', onClose)
      windowShown(id, null)
      w.close()
    }
  }, [id])

  // Opened again from Mail: to the front
  useEffect(() => {
    if (focus) win?.focus()
  }, [focus, win])

  useEffect(() => {
    if (container) container.ownerDocument.title = subject || t('message.noSubject')
  }, [container, subject, t])

  // Its keys: Esc closes it; R, A and F answer or forward the newest message
  useEffect(() => {
    if (!win) return
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest?.('input, textarea, select, [contenteditable]'))
        return
      if (e.key === 'Escape') {
        if (win.document.querySelector('.menu, .popover')) return
        e.preventDefault()
        closeMessageWindow(id)
        return
      }
      const w = useMailWindows.getState().windows.find((x) => x.id === id)
      const latest = w?.open.messages[w.open.messages.length - 1]
      if (!w || !latest) return
      const act =
        e.key === 'r'
          ? () => reply(w.accountId, latest, 'reply')
          : e.key === 'a'
            ? () => reply(w.accountId, latest, 'all')
            : e.key === 'f'
              ? () => forward(w.accountId, [latest])
              : null
      if (!act) return
      e.preventDefault()
      composeNextInWindow()
      void act()
    }
    win.document.addEventListener('keydown', onKey)
    return () => win.document.removeEventListener('keydown', onKey)
  }, [win, id])

  return container && accountId
    ? createPortal(
        // Its menus open in it, not in Hubbub's main window
        <PortalDocument.Provider value={container.ownerDocument}>
          <ReaderOpsContext.Provider value={ops}>
            <div className="message-window">
              <MailReader accountId={accountId} win={id} />
            </div>
          </ReaderOpsContext.Provider>
          <Toast />
        </PortalDocument.Provider>,
        container
      )
    : null
}
