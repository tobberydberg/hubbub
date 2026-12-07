import { ExternalLink, Globe, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { openInNextcloud } from '@renderer/sync/files'
import { EmbeddedPage } from '../common/EmbeddedPage'

// A page of the server from a shortcut (a Deck board, a table, a form, …) in the middle of Hubbub's
// window, signed in.

export function PageView({ accountId }: { accountId: string }) {
  const { t } = useTranslation()
  const page = useApp((s) => s.accounts[accountId]?.page)
  if (!page) return <main className="center" />
  return (
    <main className="center whiteboard-view">
      <header className="channel-header">
        <Globe size={18} className="wb-icon" />
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{page.title}</span>
          </div>
          <div className="ch-meta">{page.url.replace(/^https?:\/\//, '')}</div>
        </div>
        <button
          className="icon-btn"
          title={t('page.reload')}
          onClick={() => void window.hubbub.embed.reload('center')}
        >
          <RefreshCw size={17} />
        </button>
        <button
          className="icon-btn"
          title={t('page.openInWindow')}
          onClick={() => openInNextcloud(accountId, page.url)}
        >
          <ExternalLink size={18} />
        </button>
      </header>
      <EmbeddedPage key={page.url} id="center" accountId={accountId} url={page.url} />
    </main>
  )
}
