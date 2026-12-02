import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, MonitorUp, Plus, Presentation, X } from 'lucide-react'
import { chatKey, useApp, type Whiteboard } from '@renderer/store/app'
import type { ActiveCall } from '@renderer/store/call'
import { useFeature } from '@renderer/sync/features'
import { fileLink } from '@renderer/sync/files'
import {
  isWhiteboard,
  newWhiteboardIn,
  openWhiteboardWindow,
  showWhiteboardInCall,
  whiteboardsIn
} from '@renderer/sync/whiteboard'
import { EmbeddedPage } from '../common/EmbeddedPage'
import { Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'

// Whiteboards in a call: one of the conversation's whiteboards (or a new one, shared there) on the stage,
// with the people in a row below. Everyone in the call can open the same board and draw along.

/** The call header's whiteboard button: the conversation's boards, a new one, or none */
export function WhiteboardButton({ call }: { call: ActiveCall }) {
  const on = useFeature(call.accountId, 'whiteboard')
  const [menu, setMenu] = useState<Anchor | null>(null)
  const [boards, setBoards] = useState<Whiteboard[] | null>(null)
  useEffect(() => {
    if (!menu) return
    let current = true
    setBoards(null)
    whiteboardsIn(call.accountId, call.token)
      .then((b) => current && setBoards(b))
      .catch(() => current && setBoards([]))
    return () => {
      current = false
    }
  }, [menu, call.accountId, call.token])
  if (!on) return null
  const pick = (fn: () => void) => () => {
    setMenu(null)
    fn()
  }
  return (
    <>
      <button
        className={call.whiteboard ? 'active' : ''}
        title="Whiteboard"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.right, y: r.bottom + 4, alignRight: true })
        }}
      >
        <Presentation size={16} />
      </button>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)}>
          {call.whiteboard && (
            <>
              <MenuItem
                icon={<X size={18} />}
                label="Close the whiteboard"
                onClick={pick(() => showWhiteboardInCall(null))}
              />
              <MenuSeparator />
            </>
          )}
          <MenuTitle>Whiteboards in this conversation</MenuTitle>
          {boards === null ? (
            <MenuItem label="Loading…" disabled onClick={() => undefined} />
          ) : boards.length === 0 ? (
            <MenuItem label="None yet" disabled onClick={() => undefined} />
          ) : (
            boards
              .slice(0, 8)
              .map((b) => (
                <MenuItem
                  key={b.fileId}
                  icon={<Presentation size={18} />}
                  label={b.name.replace(/\.whiteboard$/i, '')}
                  checked={call.whiteboard?.fileId === b.fileId}
                  onClick={pick(() => showWhiteboardInCall(b))}
                />
              ))
          )}
          <MenuSeparator />
          <MenuItem
            icon={<Plus size={18} />}
            label="New whiteboard…"
            hint="shared here"
            onClick={pick(() => newWhiteboardIn(call.accountId, call.token))}
          />
        </Menu>
      )}
    </>
  )
}

/** The whiteboard on the call's stage; in the popped-out call, a button to open it in a window */
export function WhiteboardStage({
  call,
  board,
  popout,
  screen
}: {
  call: ActiveCall
  board: Whiteboard
  popout: boolean
  /** Who shares a screen meanwhile, to switch to it */
  screen: string | null
}) {
  return (
    <div className="cv-board">
      {popout ? (
        <div className="cv-board-away">
          <Presentation size={40} strokeWidth={1.5} />
          <p>{board.name.replace(/\.whiteboard$/i, '')}</p>
          <button className="ev-btn light" onClick={() => openWhiteboardWindow(call.accountId, board.fileId)}>
            <ExternalLink size={15} /> Open the whiteboard in a window
          </button>
        </div>
      ) : (
        <EmbeddedPage
          key={board.fileId}
          accountId={call.accountId}
          url={fileLink(call.accountId, board.fileId)}
          className="cv-board-page"
        />
      )}
      {screen && (
        <button className="cv-board-screen" onClick={() => showWhiteboardInCall(null)}>
          <MonitorUp size={15} /> {screen} is sharing a screen · Show it
        </button>
      )}
    </div>
  )
}

/** Someone shared a whiteboard in the conversation during the call: offered for the stage */
export function SharedBoardNotice({ call, selfId }: { call: ActiveCall; selfId?: string }) {
  const chat = useApp((s) => s.chats[chatKey(call.accountId, call.token)])
  const [dismissed, setDismissed] = useState<string | null>(null)
  const shared = useMemo(() => {
    if (!chat) return null
    for (let i = chat.ids.length - 1; i >= 0; i--) {
      const m = chat.byId[chat.ids[i]]
      if (!m || m.timestamp * 1000 < call.joinedAt) break
      const f =
        m.messageParameters && !Array.isArray(m.messageParameters) ? m.messageParameters.file : undefined
      if (f && isWhiteboard({ name: f.name, mime: f.mimetype }) && m.actorId !== selfId)
        return {
          by: m.actorDisplayName,
          board: { fileId: f.id, name: f.name, path: typeof f.path === 'string' ? f.path : undefined }
        }
    }
    return null
  }, [chat, call.joinedAt, selfId])
  if (!shared || dismissed === shared.board.fileId || call.whiteboard?.fileId === shared.board.fileId)
    return null
  return (
    <div className="cv-board-notice">
      <Presentation size={16} />
      <span>
        {shared.by} shared the whiteboard “{shared.board.name.replace(/\.whiteboard$/i, '')}”
      </span>
      <button className="ev-btn light" onClick={() => showWhiteboardInCall(shared.board)}>
        Show it
      </button>
      <button className="icon-btn small" title="Not now" onClick={() => setDismissed(shared.board.fileId)}>
        <X size={15} />
      </button>
    </div>
  )
}
