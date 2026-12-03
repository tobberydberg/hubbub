import { useEffect, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, FileX, RefreshCw } from 'lucide-react'
import { useApp } from '@renderer/store/app'
import { downloadToComputer } from '@renderer/sync/files'
import {
  closeOfficeDocument,
  officeEditorUrl,
  openDocumentInBrowser,
  type OfficeApp
} from '@renderer/sync/office'
import { EmbeddedPage } from '../common/EmbeddedPage'
import { FileTypeIcon } from '../channel/Attachments'

// An office document in the middle of Hubbub's window, in the server's office app (Nextcloud Office,
// Euro-Office or ONLYOFFICE): everyone who has it open edits together, as on the web. Going elsewhere
// closes it, which saves it and lets go of the file. Without an office app on the server it can be
// opened in the browser or downloaded.

export function OfficeView({ accountId }: { accountId: string }) {
  const doc = useApp((s) => s.accounts[accountId]?.office)
  // The editor's page (undefined while it's asked for, null without an office app for it)
  const [editor, setEditor] = useState<{ url: string; app: OfficeApp } | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const fileId = doc?.fileId
  useEffect(() => {
    if (!doc) return
    let current = true
    setEditor(undefined)
    setFailed(false)
    void officeEditorUrl(accountId, doc)
      .catch(() => null)
      .then((e) => current && setEditor(e))
    return () => {
      current = false
    }
    // The document, by what it is
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, fileId])
  if (!doc) return <main className="center" />
  const app = editor?.app
  return (
    <main className="center whiteboard-view office-view">
      <header className="channel-header">
        <button
          className="icon-btn"
          title={doc.back === 'files' || !doc.back ? 'Back to Files' : 'Back'}
          onClick={() => closeOfficeDocument(accountId)}
        >
          <ArrowLeft size={18} />
        </button>
        <span className="wb-icon office-icon">
          <FileTypeIcon mime={doc.mime} />
        </span>
        <div className="ch-main">
          <div className="ch-title-row">
            <span className="ch-title">{doc.name}</span>
          </div>
          <div className="ch-meta">
            {editor === undefined
              ? 'Opening…'
              : app
                ? `${app.name} · everyone who has it open edits along`
                : 'No office app on the server'}
          </div>
        </div>
        {app && (
          <button
            className="icon-btn"
            title="Reload"
            onClick={() => {
              // A page for the editor alone opens once: ask for a new one
              if (app.direct) {
                setEditor(undefined)
                void officeEditorUrl(accountId, doc)
                  .catch(() => null)
                  .then(setEditor)
              } else void window.hubbub.embed.reload('center')
            }}
          >
            <RefreshCw size={17} />
          </button>
        )}
        {doc.path && (
          <button
            className="icon-btn"
            title="Download"
            onClick={() => void downloadToComputer(accountId, doc.path!, doc.name)}
          >
            <Download size={18} />
          </button>
        )}
        <button
          className="icon-btn"
          title="Open in browser"
          onClick={() => openDocumentInBrowser(accountId, doc.fileId)}
        >
          <ExternalLink size={18} />
        </button>
      </header>
      {editor && !failed ? (
        <EmbeddedPage
          key={editor.url}
          id="center"
          accountId={accountId}
          url={editor.url}
          onError={() => setFailed(true)}
          onClose={() => closeOfficeDocument(accountId)}
        />
      ) : editor === undefined ? (
        <div className="embedded-page">
          <div className="spinner" />
        </div>
      ) : (
        <div className="office-none">
          <FileX size={40} strokeWidth={1.5} />
          <p>
            {failed
              ? `${app?.name ?? 'The office app'} couldn’t open ${doc.name}.`
              : `This server has no office app to edit ${doc.name} in Hubbub.`}
          </p>
          <div className="office-none-actions">
            <button className="ev-btn" onClick={() => openDocumentInBrowser(accountId, doc.fileId)}>
              <ExternalLink size={15} /> Open in browser
            </button>
            {doc.path && (
              <button
                className="ev-btn light"
                onClick={() => void downloadToComputer(accountId, doc.path!, doc.name)}
              >
                <Download size={15} /> Download
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
