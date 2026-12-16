import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Folder, Maximize2, Upload, X } from 'lucide-react'
import { FolderIcon } from '../common/FolderIcon'
import { useTranslation } from 'react-i18next'
import { media } from '@shared/ipc'
import { assistant } from '@renderer/api/assistant'
import { isListShape, type Shape } from '@renderer/lib/ai-tasks'
import { crumbs, folderBadge, parseFolder, type DavFile } from '@renderer/lib/files'
import { formatBytes } from '@renderer/lib/messages'
import { setApp, showToast, useApp } from '@renderer/store/app'
import { useAssistant } from '@renderer/store/assistant'
import { aiErrorText } from '@renderer/sync/ai'
import { Modal } from '../common/Modal'

// A file for an AI task (an image to describe, a recording to transcribe): one from your Nextcloud
// files, or one from this computer, uploaded into the Assistant's folder first. Tasks take files by
// their id in your files.

export interface PickedFile {
  fileId: number
  name: string
  /** Where it is in your files, and what it is, when known (to show it in the file viewer) */
  path?: string
  mime?: string
  size?: number
}

/** Which files fit: "image/" for images, "audio/" for audio, … */
function mimeFor(shape: Shape): string | null {
  if (/Image/.test(shape.type)) return 'image/'
  if (/Audio/.test(shape.type)) return 'audio/'
  if (/Video/.test(shape.type)) return 'video/'
  return null
}

export function FileField({
  accountId,
  shape,
  value,
  onChange
}: {
  accountId: string
  shape: Shape
  value: PickedFile | PickedFile[] | undefined
  onChange: (value: PickedFile | PickedFile[] | undefined) => void
}) {
  const { t } = useTranslation(['assistant', 'common'])
  const many = isListShape(shape)
  const files = value === undefined ? [] : Array.isArray(value) ? value : [value]
  const canUpload = useAssistant((s) => typeof s.accounts[accountId]?.assistant === 'string')
  const userId = useApp((s) => s.accounts[accountId]?.info.userId ?? '')
  const [picking, setPicking] = useState(false)
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mime = mimeFor(shape)

  const add = (picked: PickedFile[]): void => {
    if (!picked.length) return
    if (many) onChange([...files, ...picked.filter((p) => !files.some((f) => f.fileId === p.fileId))])
    else onChange(picked[0])
  }

  const upload = async (list: FileList | null): Promise<void> => {
    if (!list?.length) return
    setUploading(true)
    try {
      const folder =
        ((await assistant(accountId).folderPath()) ?? '/Assistant').replace(/^\/[^/]+\/files/, '') || '/'
      const picked: PickedFile[] = []
      for (const file of Array.from(list).slice(0, many ? 10 : 1)) {
        const up = await window.hubbub.upload({
          accountId,
          remotePath: `${folder.replace(/\/+$/, '')}/${file.name}`,
          data: await file.arrayBuffer(),
          contentType: file.type
        })
        if (!up.ok) throw new Error(up.error || t('files.uploadFailed', { status: up.status }))
        const name = up.path.split('/').pop() || file.name
        const base = { name, path: up.path, mime: file.type || undefined, size: file.size }
        // The id the server gave the new file; else it's looked for in the folder (by the name's one form)
        if (up.fileId) {
          picked.push({ fileId: Number(up.fileId), ...base })
          continue
        }
        const listing = parseFolder(await window.hubbub.folder(accountId, folder), userId)
        const found = listing.find((f) => f.path.normalize('NFC') === up.path.normalize('NFC'))
        if (!found?.fileId) throw new Error(t('files.notFound'))
        picked.push({ fileId: Number(found.fileId), ...base, name: found.name, path: found.path })
      }
      add(picked)
    } catch (err) {
      showToast(t('files.couldNotUpload', { error: aiErrorText(err) }), 'error')
    } finally {
      setUploading(false)
      if (input.current) input.current.value = ''
    }
  }

  const remove = (f: PickedFile) => (): void =>
    onChange(many ? files.filter((x) => x.fileId !== f.fileId) : undefined)
  // A picture shown large, opening full size in the file viewer
  const view = (f: PickedFile) => (): void =>
    setApp({
      modal: {
        type: 'preview',
        index: 0,
        items: [
          {
            key: `files:${accountId}:${f.path ?? f.fileId}`,
            name: f.name,
            mime: f.mime,
            size: f.size,
            hasPreview: true,
            source: { kind: 'files', accountId, path: f.path, fileId: String(f.fileId) }
          }
        ]
      }
    })

  return (
    <div className="ai-files">
      {files.map((f) =>
        mime === 'image/' ? (
          <figure key={f.fileId} className="ai-file-picture">
            <button className="ai-file-picture-view" title={t('files.viewFull')} onClick={view(f)}>
              <img src={media.preview(accountId, String(f.fileId), 800)} alt={f.name} />
            </button>
            <span className="ai-file-picture-tools">
              <button className="icon-btn small" title={t('files.viewFull')} onClick={view(f)}>
                <Maximize2 size={14} />
              </button>
              <button className="icon-btn small" title={t('common:actions.remove')} onClick={remove(f)}>
                <X size={14} />
              </button>
            </span>
            <figcaption>
              {f.name}
              {f.size !== undefined && ` · ${formatBytes(f.size)}`}
            </figcaption>
          </figure>
        ) : (
          <span key={f.fileId} className="ai-file-chip">
            <span>{f.name}</span>
            <button className="icon-btn small" title={t('common:actions.remove')} onClick={remove(f)}>
              <X size={12} />
            </button>
          </span>
        )
      )}
      {(many || !files.length) && (
        <span className="ai-file-buttons">
          <button className="btn btn-tertiary small" onClick={() => setPicking(true)}>
            <Folder size={14} /> {t('files.fromNextcloud')}
          </button>
          {canUpload && (
            <button
              className="btn btn-tertiary small"
              disabled={uploading}
              onClick={() => input.current?.click()}
            >
              <Upload size={14} /> {uploading ? t('files.uploading') : t('files.fromComputer')}
            </button>
          )}
          <input
            ref={input}
            type="file"
            hidden
            multiple={many}
            accept={mime ? `${mime}*` : undefined}
            onChange={(e) => void upload(e.target.files)}
          />
        </span>
      )}
      {picking && (
        <PickFromNextcloud
          accountId={accountId}
          mime={mime}
          many={many}
          onClose={() => setPicking(false)}
          onPick={(picked) => {
            setPicking(false)
            add(picked)
          }}
        />
      )}
    </div>
  )
}

function PickFromNextcloud({
  accountId,
  mime,
  many,
  onClose,
  onPick
}: {
  accountId: string
  mime: string | null
  many: boolean
  onClose: () => void
  onPick: (files: PickedFile[]) => void
}) {
  const { t } = useTranslation(['assistant', 'common'])
  const userId = useApp((s) => s.accounts[accountId]?.info.userId ?? '')
  const [path, setPath] = useState('/')
  const [files, setFiles] = useState<DavFile[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<DavFile[]>([])

  useEffect(() => {
    let current = true
    setFiles(null)
    setError(null)
    window.hubbub
      .folder(accountId, path)
      .then((xml) => current && setFiles(parseFolder(xml, userId)))
      .catch((err: unknown) => current && setError(aiErrorText(err)))
    return () => {
      current = false
    }
  }, [accountId, userId, path])

  const fits = (f: DavFile): boolean => f.folder || !mime || !!f.mime?.startsWith(mime)
  const shown = (files ?? [])
    .filter(fits)
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
  const done = (list: DavFile[]): void =>
    onPick(
      list
        .filter((f) => f.fileId)
        .map((f) => ({ fileId: Number(f.fileId), name: f.name, path: f.path, mime: f.mime, size: f.size }))
    )

  return (
    <Modal
      title={t('files.pickTitle')}
      onClose={onClose}
      footer={
        many ? (
          <>
            <button className="btn btn-tertiary" onClick={onClose}>
              {t('common:actions.cancel')}
            </button>
            <button className="btn btn-primary" disabled={!chosen.length} onClick={() => done(chosen)}>
              {chosen.length ? t('files.chooseCount', { n: chosen.length }) : t('files.choose')}
            </button>
          </>
        ) : undefined
      }
    >
      <nav className="fp-crumbs ai-pick-crumbs" aria-label={t('files.folder')}>
        {crumbs(path).map((c, i, all) => (
          <span key={c.path} className="fp-crumb">
            {i > 0 && <ChevronRight size={14} />}
            <button disabled={i === all.length - 1} onClick={() => setPath(c.path)}>
              {c.name}
            </button>
          </span>
        ))}
      </nav>
      <div className="ai-pick-list">
        {error ? (
          <p className="ai-error">{error}</p>
        ) : !files ? (
          <div className="spinner" />
        ) : !shown.length ? (
          <p className="help">{t('files.nothingFits')}</p>
        ) : (
          shown.map((f) => {
            const on = chosen.some((c) => c.path === f.path)
            return (
              <button
                key={f.path}
                className={`ai-pick-item${on ? ' on' : ''}`}
                onClick={() => {
                  if (f.folder) setPath(f.path)
                  else if (!many) done([f])
                  else setChosen(on ? chosen.filter((c) => c.path !== f.path) : [...chosen, f])
                }}
              >
                {f.folder ? (
                  <FolderIcon size={20} badge={folderBadge(f)} />
                ) : f.hasPreview && f.fileId ? (
                  <img src={media.preview(accountId, f.fileId, 64)} alt="" />
                ) : (
                  <span className="ai-pick-blank" />
                )}
                <span>{f.name}</span>
              </button>
            )
          })
        )}
      </div>
    </Modal>
  )
}
