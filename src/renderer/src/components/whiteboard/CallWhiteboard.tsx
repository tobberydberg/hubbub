import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, MonitorUp, Plus, Presentation, X } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { chatKey, useApp, type Whiteboard } from '@renderer/store/app'
import type { ActiveCall } from '@renderer/store/call'
import { useFeature } from '@renderer/sync/features'
import {
  isWhiteboard,
  newWhiteboardIn,
  openWhiteboardWindow,
  showOnStage,
  showWhiteboardInCall,
  whiteboardsIn
} from '@renderer/sync/whiteboard'
import { BoardPage, BoardThemeButton } from './WhiteboardView'
import { Menu, MenuItem, MenuSeparator, MenuTitle, type Anchor } from '../common/Menu'
import { BetaBadge } from '../common/BetaBadge'
import { PinnedTag } from '../calls/ParticipantMenu'

// Whiteboards in a call: one of the conversation's whiteboards (or a new one, shared there) on the stage,
// with the people in a row below, as a shared screen is. Putting it there puts it on everyone's stage who
// uses Hubbub, and everyone draws on it together; anyone can take it away again. Those using Talk on the
// web find it in the chat.

const title = (name: string): string => name.replace(/\.whiteboard$/i, '')

/** The call header's whiteboard button: the conversation's boards, a new one, or none */
export function WhiteboardButton({ call }: { call: ActiveCall }) {
  const { t } = useTranslation(['files', 'common'])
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
        title={t('whiteboard.whiteboard')}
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
                label={t('whiteboard.stopShowing')}
                hint={t('whiteboard.forEveryone')}
                onClick={pick(() => showWhiteboardInCall(null))}
              />
              <MenuSeparator />
            </>
          )}
          <MenuTitle>{t('whiteboard.inConversation')}</MenuTitle>
          {boards === null ? (
            <MenuItem label={t('common:status.loading')} disabled onClick={() => undefined} />
          ) : boards.length === 0 ? (
            <MenuItem label={t('whiteboard.noneYet')} disabled onClick={() => undefined} />
          ) : (
            boards
              .slice(0, 8)
              .map((b) => (
                <MenuItem
                  key={b.fileId}
                  icon={<Presentation size={18} />}
                  label={title(b.name)}
                  checked={call.whiteboard?.fileId === b.fileId}
                  onClick={pick(() => showWhiteboardInCall(b))}
                />
              ))
          )}
          <MenuSeparator />
          <MenuItem
            icon={<Plus size={18} />}
            label={t('whiteboard.new')}
            hint={t('whiteboard.sharedInChat')}
            onClick={pick(() => newWhiteboardIn(call.accountId, call.token))}
          />
        </Menu>
      )}
    </>
  )
}

/** The whiteboard on the call's stage, with a bar above it saying whose it is */
export function WhiteboardStage({
  call,
  board,
  screen,
  pinned = false
}: {
  call: ActiveCall
  board: Whiteboard
  /** Who shares a screen meanwhile, to switch to it */
  screen: string | null
  /** You pinned it to your stage */
  pinned?: boolean
}) {
  const { t } = useTranslation('files')
  return (
    <div className="cv-board">
      <div className="cv-board-bar">
        <Presentation size={15} />
        <span className="cv-board-title">
          <Trans
            t={t}
            i18nKey={call.whiteboardBy ? 'whiteboard.shownBy' : 'whiteboard.drawAlong'}
            values={{ name: title(board.name), by: call.whiteboardBy }}
            components={{ b: <b /> }}
          />
        </span>
        <BetaBadge />
        {pinned && <PinnedTag />}
        {screen && (
          <button className="cv-board-switch" onClick={() => showOnStage('screen')}>
            <MonitorUp size={14} /> {t('whiteboard.screenShared', { name: screen })}
          </button>
        )}
        <BoardThemeButton small />
        <button
          className="icon-btn small"
          title={t('menu.openInWindow')}
          onClick={() => openWhiteboardWindow(call.accountId, board.fileId)}
        >
          <ExternalLink size={15} />
        </button>
        <button
          className="icon-btn small"
          title={t('whiteboard.stopShowingForEveryone')}
          onClick={() => showWhiteboardInCall(null)}
        >
          <X size={16} />
        </button>
      </div>
      <BoardPage
        key={board.fileId}
        accountId={call.accountId}
        fileId={board.fileId}
        className="cv-board-page"
      />
    </div>
  )
}

/** Someone shared a whiteboard in the conversation during the call: offered for the stage */
export function SharedBoardNotice({ call, selfId }: { call: ActiveCall; selfId?: string }) {
  const { t } = useTranslation('files')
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
      <span>{t('whiteboard.sharedBy', { name: shared.by, board: title(shared.board.name) })}</span>
      <button className="ev-btn light" onClick={() => showWhiteboardInCall(shared.board)}>
        {t('whiteboard.showIt')}
      </button>
      <button
        className="icon-btn small"
        title={t('whiteboard.notNow')}
        onClick={() => setDismissed(shared.board.fileId)}
      >
        <X size={15} />
      </button>
    </div>
  )
}
