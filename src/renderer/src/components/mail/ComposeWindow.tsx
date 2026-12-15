import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { useMail } from '@renderer/store/mail'
import { composeWindowClosed } from '@renderer/sync/mail'
import { askBeforeClosing, askClose } from '@renderer/sync/mail-close'
import { adoptStyles } from '../calls/CallPopout'
import { PortalDocument } from '../common/Menu'
import { Toast } from '../common/Toast'
import { ModalHost } from '../modals/Modals'
import { MailComposer } from './MailComposer'

// Messages written in windows of their own: one window each, drawn by this page through a portal (like the
// popped-out call), so the message stays where it is in Hubbub's state and Hubbub's main window is free to
// show anything else meanwhile. The window is named after the message's subject. Closing it keeps the
// message (as a bar in Mail, saved as a draft), after asking when something in it isn't saved yet (the
// window stays open meanwhile; quitting Hubbub doesn't ask, see compose-window.ts); sending or discarding
// it closes it.

/** The start of a message window's frame name (main process: compose-window.ts) */
const FRAME_NAME = 'hubbub-compose-'

export function ComposeWindows() {
  const ids = useMail(useShallow((s) => s.shelf.filter((c) => c.window).map((c) => c.id)))
  return (
    <>
      {ids.map((id) => (
        <ComposeWindow key={id} id={id} />
      ))}
    </>
  )
}

function ComposeWindow({ id }: { id: string }) {
  const { t } = useTranslation('mail')
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const subject = useMail((s) => s.shelf.find((c) => c.id === id)?.subject ?? '')

  useEffect(() => {
    const win = window.open('about:blank', `${FRAME_NAME}${id}`)
    if (!win) {
      composeWindowClosed(id)
      return
    }
    const doc = win.document
    adoptStyles(doc)
    doc.body.className = 'compose-window-body'
    const el = doc.createElement('div')
    el.className = 'compose-window-root'
    doc.body.appendChild(el)
    // The theme follows Hubbub's while the window is open
    const root = document.documentElement
    const theme = new MutationObserver(() => {
      doc.documentElement.setAttribute('style', root.getAttribute('style') ?? '')
      doc.documentElement.dataset.dark = root.dataset.dark
    })
    theme.observe(root, { attributes: true, attributeFilter: ['style', 'data-dark'] })
    // Closed by hand: the message is kept
    let closing = false
    const onClose = (): void => {
      if (!closing) composeWindowClosed(id)
    }
    win.addEventListener('pagehide', onClose)
    // Something in it isn't saved: the window stays, and asks
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (closing || !askBeforeClosing(id)) return
      e.preventDefault()
      e.returnValue = ''
      askClose(id, 'window')
    }
    win.addEventListener('beforeunload', onBeforeUnload)
    setContainer(el)
    win.focus()
    return () => {
      closing = true
      theme.disconnect()
      win.removeEventListener('pagehide', onClose)
      win.removeEventListener('beforeunload', onBeforeUnload)
      win.close()
    }
  }, [id])

  useEffect(() => {
    if (container) container.ownerDocument.title = subject || t('sidebar.newMessage')
  }, [container, subject, t])

  return container
    ? createPortal(
        // Its menus and dialogs open in it, not in Hubbub's main window
        <PortalDocument.Provider value={container.ownerDocument}>
          <MailComposer inWindow={id} />
          <ModalHost inWindow={id} />
          <Toast />
        </PortalDocument.Provider>,
        container
      )
    : null
}
