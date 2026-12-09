import { useEffect, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, FileX, Laptop, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { downloadToComputer } from '@renderer/sync/files'
import {
  closeOfficeDocument,
  officeEditorUrl,
  openDocumentInBrowser,
  type OfficeApp
} from '@renderer/sync/office'
import { openOnComputer, useDefaultApp } from '@renderer/sync/files-outside'
import { EmbeddedPage } from '../common/EmbeddedPage'
import { FileTypeIcon } from '../channel/Attachments'

// An office document in the middle of Hubbub's window, in the server's office app (Nextcloud Office,
// Euro-Office or ONLYOFFICE): everyone who has it open edits together, as on the web. Going elsewhere
// closes it, which saves it and lets go of the file. Without an office app on the server it can be
// opened in the browser or downloaded.

export function OfficeView({ accountId }: { accountId: string }) {
  const { t } = useTranslation('files')
  const doc = useApp((s) => s.accounts[accountId]?.office)
  // The editor's page (undefined while it's asked for, null without an office app for it)
  const [editor, setEditor] = useState<{ url: string; app: OfficeApp } | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const computerApp = useDefaultApp(doc?.name)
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
          title={doc.back === 'files' || !doc.back ? t('office.backToFiles') : t('office.back')}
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
              ? t('office.opening')
              : app
                ? t('office.editsAlong', { app: app.name })
                : t('office.noApp')}
          </div>
        </div>
        {app && (
          <button
            className="icon-btn"
            title={t('office.reload')}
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
            title={computerApp ? t('filesOpen.openIn', { app: computerApp }) : t('filesOpen.openInDefault')}
            onClick={() =>
              // There instead: this one closes (saved), so the two don't edit it at once
              void openOnComputer(accountId, { path: doc.path!, name: doc.name, mime: doc.mime }).then(
                (opened) => opened && closeOfficeDocument(accountId)
              )
            }
          >
            <Laptop size={18} />
          </button>
        )}
        {doc.path && (
          <button
            className="icon-btn"
            title={t('menu.download')}
            onClick={() => void downloadToComputer(accountId, doc.path!, doc.name)}
          >
            <Download size={18} />
          </button>
        )}
        <button
          className="icon-btn"
          title={t('menu.openInBrowser')}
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
              ? app
                ? t('office.appFailed', { app: app.name, name: doc.name })
                : t('office.failed', { name: doc.name })
              : t('office.none', { name: doc.name })}
          </p>
          <div className="office-none-actions">
            <button className="ev-btn" onClick={() => openDocumentInBrowser(accountId, doc.fileId)}>
              <ExternalLink size={15} /> {t('menu.openInBrowser')}
            </button>
            {doc.path && (
              <button
                className="ev-btn light"
                onClick={() => void downloadToComputer(accountId, doc.path!, doc.name)}
              >
                <Download size={15} /> {t('menu.download')}
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
