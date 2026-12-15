import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BarChart3,
  CornerDownRight,
  Download,
  KanbanSquare,
  MapPin,
  Mic,
  Paperclip,
  Video
} from 'lucide-react'
import { media } from '@shared/ipc'
import type { ChatMessage, RichObjectParameter } from '@shared/talk-types'
import { talk, type SharedItemType } from '@renderer/api/talk'
import { formatBytes, params } from '@renderer/lib/messages'
import { openChatFile, previewChatFile } from '@renderer/sync/preview'
import { jumpToMessage } from '@renderer/sync/actions'
import { downloadToComputer } from '@renderer/sync/files'
import { FileTypeIcon } from '../channel/Attachments'
import { dateLocale } from '@renderer/lib/locale'

// Everything shared in a conversation, like Talk's "Shared items": pictures and videos, files,
// voice messages, polls, locations, Deck cards and recordings, newest first, each kind with more on
// request.

const OVERVIEW = 7

const SECTIONS = [
  { type: 'media', titleKey: 'shared.media' },
  { type: 'file', titleKey: 'shared.files' },
  { type: 'voice', titleKey: 'shared.voice' },
  { type: 'audio', titleKey: 'shared.audio' },
  { type: 'recording', titleKey: 'shared.recordings' },
  { type: 'poll', titleKey: 'shared.polls' },
  { type: 'location', titleKey: 'shared.locations' },
  { type: 'deckcard', titleKey: 'shared.deckCards' },
  { type: 'other', titleKey: 'shared.other' }
] as const satisfies readonly { type: SharedItemType; titleKey: string }[]

type Items = Partial<Record<SharedItemType, ChatMessage[]>>

export function SharedItemsPanel({ accountId, token }: { accountId: string; token: string }) {
  const { t } = useTranslation(['chat', 'common'])
  const [items, setItems] = useState<Items | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Kinds where everything is loaded */
  const [complete, setComplete] = useState<Partial<Record<SharedItemType, boolean>>>({})
  const [loading, setLoading] = useState<SharedItemType | null>(null)

  useEffect(() => {
    let current = true
    setItems(null)
    setComplete({})
    talk(accountId)
      .sharedOverview(token, OVERVIEW)
      .then((data) => {
        if (!current) return
        setItems(data)
        const done: Partial<Record<SharedItemType, boolean>> = {}
        for (const s of SECTIONS) done[s.type] = (data[s.type]?.length ?? 0) < OVERVIEW
        setComplete(done)
      })
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      current = false
    }
  }, [accountId, token])

  const more = async (type: SharedItemType): Promise<void> => {
    const shown = items?.[type] ?? []
    setLoading(type)
    try {
      const older = await talk(accountId).sharedItems(token, type, shown[shown.length - 1]?.id, 50)
      setItems((prev) => ({ ...prev, [type]: [...(prev?.[type] ?? []), ...older] }))
      if (older.length < 50) setComplete((c) => ({ ...c, [type]: true }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(null)
  }

  if (error) return <div className="empty-state">{error}</div>
  if (!items) {
    return (
      <div className="empty-state">
        <div className="spinner" />
      </div>
    )
  }
  const sections = SECTIONS.filter((s) => items[s.type]?.length)
  if (!sections.length) {
    return (
      <div className="empty-state">
        <Paperclip size={28} />
        <p>{t('shared.nothing')}</p>
      </div>
    )
  }

  const go = (m: ChatMessage): void => void jumpToMessage(accountId, token, m.id)

  return (
    <div className="rhs-body shared-items">
      {sections.map(({ type, titleKey }) => {
        const list = items[type] ?? []
        return (
          <section key={type} className="shared-section">
            <div className="rhs-section-title">{t(titleKey)}</div>
            {type === 'media' ? (
              <div className="shared-media">
                {list.map((m) => (
                  <MediaTile key={m.id} accountId={accountId} token={token} m={m} />
                ))}
              </div>
            ) : (
              list.map((m) => (
                <ItemRow
                  key={m.id}
                  accountId={accountId}
                  token={token}
                  type={type}
                  m={m}
                  onGo={() => go(m)}
                />
              ))
            )}
            {!complete[type] && (
              <button className="shared-more" disabled={loading === type} onClick={() => void more(type)}>
                {loading === type ? t('common:status.loading') : t('shared.showMore')}
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}

const fileOf = (m: ChatMessage): RichObjectParameter | undefined => params(m).file
const objectOf = (m: ChatMessage): RichObjectParameter | undefined => params(m).object

const when = (m: ChatMessage): string =>
  new Date(m.timestamp * 1000).toLocaleDateString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  })

function MediaTile({ accountId, token, m }: { accountId: string; token: string; m: ChatMessage }) {
  const { t } = useTranslation('chat')
  const f = fileOf(m)
  if (!f) return null
  const preview = f['preview-available'] === 'yes'
  return (
    <button
      className="shared-tile"
      title={t('shared.tileTitle', { name: f.name, author: m.actorDisplayName, date: when(m) })}
      // In the file viewer, stepping through all the conversation shared
      onClick={() => previewChatFile(accountId, token, f, { by: m.actorDisplayName, at: m.timestamp * 1000 })}
    >
      {preview ? (
        <img src={media.preview(accountId, f.id, 256)} alt={f.name} loading="lazy" draggable={false} />
      ) : (
        <span className="shared-tile-icon">
          <FileTypeIcon mime={f.mimetype} />
        </span>
      )}
      {f.mimetype?.startsWith('video/') && (
        <span className="shared-tile-video">
          <Video size={14} />
        </span>
      )}
    </button>
  )
}

const ICONS: Partial<Record<SharedItemType, ReactNode>> = {
  voice: <Mic size={20} />,
  poll: <BarChart3 size={20} />,
  location: <MapPin size={20} />,
  deckcard: <KanbanSquare size={20} />
}

function ItemRow({
  accountId,
  token,
  type,
  m,
  onGo
}: {
  accountId: string
  token: string
  type: SharedItemType
  m: ChatMessage
  onGo: () => void
}) {
  const { t } = useTranslation('chat')
  const f = fileOf(m)
  const o = objectOf(m)
  const name = f?.name ?? o?.name ?? m.message
  const meta = [f ? formatBytes(f.size) : '', m.actorDisplayName, when(m)].filter(Boolean).join(' · ')
  // Files open in the viewer (office documents and whiteboards as before); the rest is best seen where it
  // was shared
  const open =
    f && (type === 'file' || type === 'audio' || type === 'media' || type === 'recording')
      ? () => openChatFile(accountId, token, f, { by: m.actorDisplayName, at: m.timestamp * 1000 })
      : onGo
  return (
    <div className="shared-row">
      <button
        className="shared-row-main"
        title={f ? t('attachments.openFile', { name }) : t('shared.showInConversation')}
        onClick={open}
      >
        <span className="file-icon">{ICONS[type] ?? <FileTypeIcon mime={f?.mimetype} />}</span>
        <span className="shared-row-text">
          <span className="shared-row-name">{name}</span>
          <span className="shared-row-meta">{meta}</span>
        </span>
      </button>
      {f && typeof f.path === 'string' && (
        <button
          className="icon-btn small"
          title={t('attachments.downloadFile', { name })}
          onClick={() => void downloadToComputer(accountId, f.path as string, f.name)}
        >
          <Download size={16} />
        </button>
      )}
      <button className="icon-btn small" title={t('shared.showInConversation')} onClick={onGo}>
        <CornerDownRight size={16} />
      </button>
    </div>
  )
}
