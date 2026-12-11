import { useEffect, useState } from 'react'
import { ArrowLeft, ExternalLink, Moon, PanelLeft, Presentation, RefreshCw, Share2, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useHasTalk } from '@renderer/sync/features'
import type { EmbedTheme } from '@shared/ipc'
import { resolveTheme } from '@renderer/lib/themes'
import { useApp } from '@renderer/store/app'
import { useBoardView } from '@renderer/store/board-view'
import { usePrefs } from '@renderer/store/prefs'
import { showView } from '@renderer/sync/actions'
import { shareInConversation } from '@renderer/sync/file-browser'
import { openWhiteboardWindow, whiteboardPage } from '@renderer/sync/whiteboard'
import { EmbeddedPage } from '../common/EmbeddedPage'
import { addShortcut } from '@renderer/sync/shortcuts'

// A whiteboard in the middle of Hubbub's window: Nextcloud Whiteboard's own editor, so drawing together
// works as on the web. It's light or dark as chosen here (by default as Hubbub's theme), not as the server's.

/** Whiteboards light or dark: as chosen, else as Hubbub's theme */
export function useBoardTheme(): EmbedTheme {
  const chosen = useBoardView((s) => s.theme)
  const appDark = resolveTheme(usePrefs((s) => s.theme)).dark
  return chosen ?? (appDark ? 'dark' : 'light')
}

/** Switches whiteboards between light and dark */
export function BoardThemeButton({ small }: { small?: boolean }) {
  const { t } = useTranslation('files')
  const theme = useBoardTheme()
  const set = useBoardView((s) => s.set)
  const size = small ? 15 : 17
  return (
    <button
      className={`icon-btn${small ? ' small' : ''}`}
      title={theme === 'dark' ? t('whiteboard.light') : t('whiteboard.dark')}
      onClick={() => set(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  )
}

export function WhiteboardView({ accountId }: { accountId: string }) {
  const { t } = useTranslation('files')
  const talk = useHasTalk(accountId)
  const board = useApp((s) => s.accounts[accountId]?.whiteboard)
  if (!board) return <main className="center" />
  return (
    <main className="center whiteboard-view">
      <header className="channel-header">
        <button
          className="icon-btn"
          title={t('office.backToFiles')}
          onClick={() => showView(accountId, 'files')}
        >
          <ArrowLeft size={18} />
        </button>
        <Presentation size={18} className="wb-icon" />
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{board.name.replace(/\.whiteboard$/i, '')}</span>
          </div>
          <div className="ch-meta">{t('whiteboard.viewSub')}</div>
        </div>
        {board.path && talk && (
          <button
            className="icon-btn"
            title={t('menu.shareInConversation')}
            onClick={() =>
              shareInConversation(accountId, {
                path: board.path!,
                name: board.name,
                folder: false,
                fileId: board.fileId,
                hasPreview: false,
                shareable: true
              })
            }
          >
            <Share2 size={18} />
          </button>
        )}
        <button
          className="icon-btn"
          title={t('menu.addToLeftBar')}
          onClick={() =>
            addShortcut(
              accountId,
              { kind: 'whiteboard', fileId: board.fileId, path: board.path },
              board.name.replace(/\.whiteboard$/i, '')
            )
          }
        >
          <PanelLeft size={18} />
        </button>
        <BoardThemeButton />
        <button
          className="icon-btn"
          title={t('office.reload')}
          onClick={() => void window.hubbub.embed.reload('center')}
        >
          <RefreshCw size={17} />
        </button>
        <button
          className="icon-btn"
          title={t('menu.openInWindow')}
          onClick={() => openWhiteboardWindow(accountId, board.fileId)}
        >
          <ExternalLink size={18} />
        </button>
      </header>
      <BoardPage key={board.fileId} id="center" accountId={accountId} fileId={board.fileId} />
    </main>
  )
}

/** A whiteboard's page inside Hubbub (see whiteboardPage), asked for when it's shown */
export function BoardPage({
  id,
  accountId,
  fileId,
  className
}: {
  id?: string
  accountId: string
  fileId: string
  className?: string
}) {
  const [url, setUrl] = useState<string | null>(null)
  const theme = useBoardTheme()
  useEffect(() => {
    let current = true
    setUrl(null)
    void whiteboardPage(accountId, fileId).then((u) => current && setUrl(u))
    return () => {
      current = false
    }
  }, [accountId, fileId])
  if (!url)
    return (
      <div className={`embedded-page ${className ?? ''}`}>
        <div className="spinner" />
      </div>
    )
  return (
    <EmbeddedPage key={url} id={id} accountId={accountId} url={url} className={className} theme={theme} />
  )
}
