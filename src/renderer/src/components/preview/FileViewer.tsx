import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Info,
  Laptop,
  Link2,
  Share2,
  Users,
  X,
  Globe
} from 'lucide-react'
import { media } from '@shared/ipc'
import { mergeList, stepIndex, viewerKey, type PreviewItem, type ViewerAction } from '@renderer/lib/preview'
import { previewKind, type PreviewKind } from '@renderer/lib/preview-kind'
import { formatBytes } from '@renderer/lib/messages'
import { dateLocale } from '@renderer/lib/locale'
import { nextcloud, type FileShare } from '@renderer/api/nextcloud'
import { setApp, type ModalState } from '@renderer/store/app'
import { copyText } from '@renderer/sync/actions'
import { useHasTalk } from '@renderer/sync/features'
import { shareInConversation } from '@renderer/sync/file-browser'
import {
  canDownload,
  downloadItem,
  linkOf,
  openItemInNextcloud,
  openItemOutside,
  shareItemPublicly
} from '@renderer/sync/preview'
import { Menu, MenuItem, anchorFrom, type Anchor } from '../common/Menu'
import { Badge, FileCard, Spinner, type ViewHandle, type ViewProps } from './parts'
import { PictureView } from './ImageView'
import { MediaView } from './MediaView'
import { TextView } from './TextView'
import { CsvView } from './TableView'
import { OfficeView } from './OfficeView'
import { EmlView, IcsView, VcfView, ZipView } from './CardViews'

// The file viewer: one file at a time over the whole window, with the list it was opened from to step
// through (← and →, the big buttons at the sides, or the strip of small pictures at the bottom). The top bar
// tells what the file is and has Download, Share, Open in Nextcloud, Details and Close. Each kind of file has
// its own view (see the files next to this one); every file is someone else's, so nothing in one runs.

const PdfView = lazy(() => import('./PdfView'))

type PreviewModal = Extract<ModalState, { type: 'preview' }>

const close = (): void => setApp({ modal: null })

/** Where focus is typed into: the viewer's own search box (its keys are its own) */
const typing = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null
  return (
    !!el &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  )
}

const changed = (ms: number): string => {
  const d = new Date(ms)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(dateLocale(), {
        day: 'numeric',
        month: 'short',
        year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric'
      })
}

export function FileViewer({ modal }: { modal: PreviewModal }) {
  const { t } = useTranslation('files')
  const [list, setList] = useState({
    items: modal.items,
    index: Math.min(modal.index, modal.items.length - 1)
  })
  const [details, setDetails] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const handle = useRef<ViewHandle>({})
  const item = list.items[list.index]
  const kind = previewKind(item.name, item.mime)
  const latest = useRef({ item, kind })
  latest.current = { item, kind }

  // The whole list, when it's read after opening (a conversation's shared files)
  const { more } = modal
  useEffect(() => {
    if (!more) return
    let current = true
    more().then(
      (fresh) => current && setList((l) => mergeList(l.items, l.index, fresh)),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [more])

  const onClose = modal.onClose
  const done = useCallback(() => {
    onClose?.(latest.current.item)
    close()
  }, [onClose])

  const register = useCallback((h: ViewHandle) => {
    handle.current = h
  }, [])
  const go = useCallback((action: 'prev' | 'next' | 'first' | 'last' | number) => {
    handle.current = {}
    setList((l) => ({
      ...l,
      index: typeof action === 'number' ? action : stepIndex(l.index, l.items.length, action)
    }))
  }, [])

  // Focus in the viewer while it's open (so the list behind doesn't take the keys), and back after
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => before?.focus?.()
  }, [])

  useEffect(() => {
    const act = (a: ViewerAction): boolean => {
      const h = handle.current
      const scroller = h.scroller?.()
      switch (a) {
        case 'close':
          done()
          return true
        case 'prev':
        case 'next':
        case 'first':
        case 'last':
          go(a)
          return true
        case 'playPause':
          if (!h.playPause) return false
          h.playPause()
          return true
        case 'seekBack':
        case 'seekForward':
          h.seek?.(a === 'seekBack' ? -10 : 10)
          return !!h.seek
        case 'zoomIn':
        case 'zoomOut':
        case 'zoomFit':
        case 'zoomActual':
          h.zoom?.(a === 'zoomIn' ? 'in' : a === 'zoomOut' ? 'out' : a === 'zoomFit' ? 'fit' : 'actual')
          return !!h.zoom
        case 'details':
          setDetails((d) => !d)
          return true
        case 'find':
          h.find?.()
          return !!h.find
        case 'scrollUp':
        case 'scrollDown':
        case 'pageUp':
        case 'pageDown': {
          if (!scroller) return false
          const page = Math.max(40, scroller.clientHeight - 60)
          scroller.scrollBy({
            top: a === 'scrollUp' ? -60 : a === 'scrollDown' ? 60 : a === 'pageUp' ? -page : page
          })
          return true
        }
      }
    }
    const onKey = (e: KeyboardEvent): void => {
      // Only keys meant for the viewer: not those typed in a dialog opened over it
      if (!root.current?.contains(e.target as Node) && e.target !== document.body) return
      const { kind } = latest.current
      const a = viewerKey(e, {
        typing: typing(e.target),
        media: (kind === 'video' || kind === 'audio') && !!handle.current.playPause,
        zoomable: !!handle.current.zoom
      })
      if (!a || !act(a)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [done, go])

  const count = list.items.length
  const meta = [
    formatBytes(item.size),
    item.modified
      ? item.by
        ? t('preview.changedBy', { when: changed(item.modified), name: item.by })
        : changed(item.modified)
      : ''
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div
      className="file-viewer"
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      tabIndex={-1}
    >
      <header className="fv-top">
        <Badge name={item.name} kind={kind} />
        <span className="fv-title">
          <b title={item.name}>{item.name}</b>
          {meta && <span className="fv-meta">{meta}</span>}
        </span>
        {count > 1 && <span className="fv-count">{t('preview.nOfCount', { n: list.index + 1, count })}</span>}
        <TopButtons item={item} details={details} onDetails={() => setDetails(!details)} onClose={done} />
      </header>
      <div className="fv-main">
        <div className="fv-stage">
          <KindView
            key={item.key}
            item={item}
            kind={kind}
            register={register}
            folder={modal.folder}
            onBackdrop={done}
          />
          {count > 1 && list.index > 0 && (
            <button
              className="fv-arrow left"
              title={t('preview.previous')}
              aria-label={t('preview.previous')}
              onClick={() => go('prev')}
            >
              <ChevronLeft size={26} />
            </button>
          )}
          {count > 1 && list.index < count - 1 && (
            <button
              className="fv-arrow right"
              title={t('preview.next')}
              aria-label={t('preview.next')}
              onClick={() => go('next')}
            >
              <ChevronRight size={26} />
            </button>
          )}
        </div>
        {details && <Details item={item} kind={kind} onClose={() => setDetails(false)} />}
      </div>
      {count > 1 && <Strip items={list.items} index={list.index} onPick={go} />}
    </div>
  )
}

function KindView(props: ViewProps & { onBackdrop: () => void }) {
  switch (props.kind) {
    case 'image':
    case 'svg':
      return <PictureView {...props} />
    case 'pdf':
      return (
        <Suspense fallback={<Spinner />}>
          <PdfView {...props} />
        </Suspense>
      )
    case 'video':
    case 'audio':
      return <MediaView {...props} />
    case 'markdown':
    case 'text':
      return <TextView {...props} />
    case 'csv':
      return <CsvView {...props} />
    case 'xlsx':
    case 'docx':
    case 'office':
      return <OfficeView {...props} />
    case 'eml':
      return <EmlView {...props} />
    case 'zip':
      return <ZipView {...props} />
    case 'ics':
      return <IcsView {...props} />
    case 'vcf':
      return <VcfView {...props} />
    default:
      return <FileCard item={props.item} kind={props.kind} />
  }
}

function TopButtons({
  item,
  details,
  onDetails,
  onClose
}: {
  item: PreviewItem
  details: boolean
  onDetails: () => void
  onClose: () => void
}) {
  const { t } = useTranslation(['files', 'notices'])
  const [share, setShare] = useState<Anchor | null>(null)
  const s = item.source
  const talkOn = useHasTalk(s.kind === 'files' ? s.accountId : '')
  const link = linkOf(item)
  return (
    <span className="fv-actions">
      {canDownload(item) && (
        <button className="fv-btn" title={t('preview.download')} onClick={() => void downloadItem(item)}>
          <Download size={17} />
        </button>
      )}
      {s.kind === 'files' && (s.path || link) && (
        <button
          className="fv-btn"
          title={t('preview.share')}
          aria-haspopup="menu"
          onClick={(e) => setShare(anchorFrom(e.currentTarget, 'right'))}
        >
          <Share2 size={17} />
        </button>
      )}
      {link ? (
        <button
          className="fv-btn"
          title={t('preview.openInNextcloud')}
          onClick={() => openItemInNextcloud(item)}
        >
          <ExternalLink size={17} />
        </button>
      ) : (
        s.kind === 'mail' && (
          <button
            className="fv-btn"
            title={t('preview.openOnComputer')}
            onClick={() => openItemOutside(item)}
          >
            <Laptop size={17} />
          </button>
        )
      )}
      <button
        className={`fv-btn${details ? ' active' : ''}`}
        title={t('preview.detailsKey')}
        aria-pressed={details}
        onClick={onDetails}
      >
        <Info size={17} />
      </button>
      <button className="fv-btn" title={t('preview.closeKey')} onClick={onClose}>
        <X size={18} />
      </button>
      {share && s.kind === 'files' && (
        <Menu anchor={share} onClose={() => setShare(null)}>
          {talkOn && s.path && (
            <MenuItem
              icon={<Users size={18} />}
              label={t('menu.shareInConversation')}
              onClick={() => {
                setShare(null)
                shareInConversation(s.accountId, {
                  path: s.path!,
                  name: item.name,
                  folder: false,
                  hasPreview: !!item.hasPreview,
                  shareable: item.shareable ?? true
                })
              }}
            />
          )}
          {s.path && (
            <MenuItem
              icon={<Globe size={18} />}
              label={t('menu.copyPublicLink')}
              onClick={() => {
                setShare(null)
                shareItemPublicly(item)
              }}
            />
          )}
          {link && (
            <MenuItem
              icon={<Link2 size={18} />}
              label={t('menu.copyLink')}
              onClick={() => {
                setShare(null)
                void copyText(link, t('notices:files.linkCopied'))
              }}
            />
          )}
        </Menu>
      )}
    </span>
  )
}

/** Details (I): what the file is, how large, when it changed, where it is and who has it */
function Details({ item, kind, onClose }: { item: PreviewItem; kind: PreviewKind; onClose: () => void }) {
  const { t } = useTranslation('files')
  const s = item.source
  const [shares, setShares] = useState<FileShare[] | null>(null)
  useEffect(() => {
    setShares(null)
    if (s.kind !== 'files' || !s.path) return
    let current = true
    nextcloud(s.accountId)
      .sharesOf(s.path)
      .then(
        (list) => current && setShares(list),
        () => current && setShares([])
      )
    return () => {
      current = false
    }
  }, [s])
  const folder = s.kind === 'files' && s.path ? s.path.split('/').slice(0, -1).join('/') || '/' : null
  const sharedWith = [
    ...new Set([
      ...(item.sharedWith ?? []),
      ...(shares ?? []).map((x) =>
        x.share_type === 3 ? t('preview.publicLink') : x.share_with_displayname || x.share_with || ''
      )
    ])
  ].filter(Boolean)
  const rows: [string, string][] = [
    [t('preview.detailKind'), item.mime || kind],
    [t('preview.detailSize'), formatBytes(item.size) || '—'],
    [t('preview.detailChanged'), item.modified ? new Date(item.modified).toLocaleString(dateLocale()) : '—'],
    ...(item.by ? ([[t('preview.detailBy'), item.by]] as [string, string][]) : []),
    ...(folder ? ([[t('preview.detailFolder'), folder]] as [string, string][]) : []),
    ...(item.owner ? ([[t('preview.detailOwner'), item.owner]] as [string, string][]) : [])
  ]
  return (
    <aside className="fv-details" aria-label={t('preview.details')}>
      <div className="fv-details-head">
        <b>{t('preview.details')}</b>
        <button className="fv-btn" title={t('preview.closeDetails')} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {s.kind === 'files' && s.fileId && item.hasPreview && (
        <img className="fv-details-thumb" src={media.preview(s.accountId, s.fileId, 256)} alt="" />
      )}
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {s.kind === 'files' && s.path && (
          <div>
            <dt>{t('preview.detailShared')}</dt>
            <dd>
              {shares === null
                ? t('preview.loading')
                : sharedWith.length
                  ? sharedWith.join(', ')
                  : t('preview.notShared')}
            </dd>
          </div>
        )}
      </dl>
    </aside>
  )
}

/** The strip of small pictures at the bottom: where you are among the files; a click jumps there */
function Strip({
  items,
  index,
  onPick
}: {
  items: PreviewItem[]
  index: number
  onPick: (i: number) => void
}) {
  const { t } = useTranslation('files')
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>('.current')
      ?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [index])
  return (
    <div className="fv-strip" ref={strip} role="listbox" aria-label={t('preview.strip')}>
      {items.map((it, i) => {
        const k = previewKind(it.name, it.mime)
        const s = it.source
        const thumb =
          s.kind === 'files' && s.fileId && it.hasPreview
            ? media.preview(s.accountId, s.fileId, 128)
            : s.kind === 'url'
              ? s.src
              : null
        return (
          <button
            key={it.key}
            role="option"
            aria-selected={i === index}
            className={`fv-thumb${i === index ? ' current' : ''}`}
            title={it.name}
            onClick={() => onPick(i)}
          >
            {thumb ? (
              <img src={thumb} alt="" loading="lazy" draggable={false} />
            ) : (
              <Badge name={it.name} kind={k} />
            )}
          </button>
        )
      })}
    </div>
  )
}
