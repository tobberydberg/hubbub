import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { FolderIcon } from '../common/FolderIcon'
import { useTranslation } from 'react-i18next'
import { crumbs, folderBadge, parseFolder, type DavFile } from '@renderer/lib/files'
import { setApp, useApp, type ModalState } from '@renderer/store/app'
import { Modal } from '../common/Modal'

// Small dialogs for Files (and Notes, Whiteboard): a name for something, and a folder to move or copy into.

const close = (): void => setApp({ modal: null })

export function AskNameModal({ modal }: { modal: Extract<ModalState, { type: 'ask-name' }> }) {
  const { t } = useTranslation('common')
  const [name, setName] = useState(modal.initial ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const cancel = (): void => {
    close()
    modal.onCancel?.()
  }
  useEffect(() => {
    // The name without its extension, ready to type over
    if (modal.selectTo !== undefined) input.current?.setSelectionRange(0, modal.selectTo)
  }, [modal.selectTo])
  const submit = async (): Promise<void> => {
    if ((!name.trim() && !modal.allowEmpty) || busy) return
    setBusy(true)
    const ok = await modal.onSubmit(modal.secret ? name : name.trim()).catch(() => false)
    setBusy(false)
    if (typeof ok === 'string') setError(ok)
    else if (ok !== false) close()
  }
  return (
    <Modal
      title={modal.title}
      onClose={cancel}
      size="small"
      footer={
        <>
          <button className="btn btn-tertiary" onClick={cancel}>
            {t('actions.cancel')}
          </button>
          <button
            className="btn btn-primary"
            disabled={(!name.trim() && !modal.allowEmpty) || busy}
            onClick={() => void submit()}
          >
            {modal.confirmLabel}
          </button>
        </>
      }
    >
      <input
        ref={input}
        type={modal.secret ? 'password' : 'text'}
        className="input"
        autoFocus
        placeholder={modal.placeholder}
        maxLength={250}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError('')
        }}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
      />
      {error && <p className="imap-note error">{error}</p>}
    </Modal>
  )
}

export function PickFolderModal({ modal }: { modal: Extract<ModalState, { type: 'pick-folder' }> }) {
  const { t } = useTranslation(['files', 'common'])
  const userId = useApp((s) => s.accounts[modal.accountId]?.info.userId ?? '')
  const [path, setPath] = useState(modal.start)
  const [folders, setFolders] = useState<DavFile[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let current = true
    setFolders(null)
    setError(null)
    window.hubbub
      .filesList(modal.accountId, path)
      .then((xml) => current && setFolders(parseFolder(xml, userId).filter((f) => f.folder)))
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      current = false
    }
  }, [modal.accountId, userId, path])

  const pick = async (): Promise<void> => {
    setBusy(true)
    const ok = await modal.onPick(path).catch(() => false)
    setBusy(false)
    if (ok !== false) close()
  }

  return (
    <Modal
      title={modal.title}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            {t('common:actions.cancel')}
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void pick()}>
            {modal.confirmLabel}
          </button>
        </>
      }
    >
      <div className="files-crumbs">
        {crumbs(path).map((c, i, all) => (
          <span key={c.path} className="files-crumb">
            <button onClick={() => setPath(c.path)} disabled={i === all.length - 1}>
              {c.name}
            </button>
            {i < all.length - 1 && <ChevronRight size={14} />}
          </span>
        ))}
      </div>
      <div className="files-picker-list">
        {error && <div className="files-empty">{error}</div>}
        {!error && !folders && <div className="files-empty">{t('common:status.loading')}</div>}
        {folders?.length === 0 && <div className="files-empty">{t('picker.noFolders')}</div>}
        {folders?.map((f) => (
          <button key={f.path} className="files-picker-item" onClick={() => setPath(f.path)}>
            <FolderIcon size={18} badge={folderBadge(f)} />
            <span>{f.name}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
