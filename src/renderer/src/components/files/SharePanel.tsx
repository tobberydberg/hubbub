import { useCallback, useEffect, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Globe,
  Link,
  Mail,
  MessagesSquare,
  Plus,
  Search,
  Trash2,
  User,
  Users,
  X
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { media } from '@shared/ipc'
import { t as translate } from '@renderer/i18n'
import { nextcloud, ShareType, type FileShare, type ShareChange, type Sharee } from '@renderer/api/nextcloud'
import {
  accessChoices,
  accessOf,
  expiryDate,
  isLinkLike,
  mayReshare,
  permissionsFor,
  shareKind,
  type Access
} from '@renderer/lib/sharing'
import { setApp, showToast } from '@renderer/store/app'
import { updateFiles, type FileRow } from '@renderer/store/files'
import { copyText } from '@renderer/sync/actions'
import { reloadFiles } from '@renderer/sync/file-browser'
import { dateLocale } from '@renderer/lib/locale'

// Who a file or folder is shared with, and changing that: share with people, groups, teams,
// conversations or email addresses, make public links, choose what each may do (view, edit, file drop,
// resharing), until when, with a password, and stop sharing. Everything is changed in Nextcloud at once.

const errorText = (err: unknown): string => {
  const m = err instanceof Error ? err.message : String(err)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

const close = (accountId: string) => () =>
  updateFiles(accountId, (f) => {
    f.sharing = null
  })

export function SharePanel({ accountId, file }: { accountId: string; file: FileRow }) {
  const { t } = useTranslation(['files', 'common'])
  const [shares, setShares] = useState<FileShare[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setShares(await nextcloud(accountId).sharesOf(file.path))
      setError(null)
    } catch (err) {
      setError(errorText(err))
      setShares([])
    }
  }, [accountId, file.path])
  useEffect(() => {
    setShares(null)
    void load()
  }, [load])

  /** Runs a change; the list (and the files, for their share marks) is read again afterwards */
  const run = async (what: string, fn: () => Promise<unknown>): Promise<boolean> => {
    try {
      await fn()
      await load()
      void reloadFiles(accountId)
      return true
    } catch (err) {
      showToast(t('share.failed', { what, error: errorText(err) }), 'error')
      await load()
      return false
    }
  }

  const api = nextcloud(accountId)
  const people = (shares ?? []).filter((s) => s.share_type !== ShareType.Link)
  const links = (shares ?? []).filter((s) => s.share_type === ShareType.Link)

  const newLink = (): void => {
    void run(t('share.linkFailed'), async () => {
      try {
        const link = await api.share(file.path, { shareType: ShareType.Link }, { permissions: 1 })
        if (link.url) void copyText(link.url, t('share.linkMade'))
      } catch (err) {
        // The server wants links to have a password (matched on the server's English message)
        if (!/password/i.test(errorText(err))) throw err
        askPassword(t('share.linkNeedsPassword'), async (password) => {
          const link = await api.share(file.path, { shareType: ShareType.Link }, { permissions: 1, password })
          if (link.url) void copyText(link.url, t('share.linkMadePassword'))
          await load()
        })
      }
    })
  }

  return (
    <aside className="share-panel">
      <div className="share-head">
        <div className="share-head-text">
          <div className="share-title">{t('share.title')}</div>
          <div className="share-file" title={file.path}>
            {file.name}
          </div>
        </div>
        <button className="icon-btn" title={t('common:actions.close')} onClick={close(accountId)}>
          <X size={18} />
        </button>
      </div>
      <div className="share-body">
        {file.owner && (
          <p className="share-note">
            {file.shareable
              ? t('share.sharedWithYou', { name: file.owner.name })
              : t('share.sharedWithYouNoReshare', { name: file.owner.name })}
          </p>
        )}
        {(!file.owner || file.shareable) && (
          <ShareSearch
            accountId={accountId}
            itemType={file.folder ? 'folder' : 'file'}
            onPick={(s) =>
              void run(t('share.shareFailed'), () =>
                api.share(file.path, { shareType: s.shareType, shareWith: s.shareWith })
              )
            }
          />
        )}
        {error && <p className="share-note error">{error}</p>}
        {shares === null ? (
          <div className="share-loading">{t('common:status.loading')}</div>
        ) : (
          <>
            <div className="share-section-title">{t('share.people')}</div>
            {people.length === 0 ? (
              <p className="share-note">{t('share.noPeople')}</p>
            ) : (
              people.map((s) => <ShareRow key={s.id} accountId={accountId} file={file} share={s} run={run} />)
            )}
            <div className="share-section-title with-action">
              <span>{t('share.links')}</span>
              {(!file.owner || file.shareable) && (
                <button className="link-btn" onClick={newLink}>
                  <Plus size={14} /> {t('share.newLink')}
                </button>
              )}
            </div>
            {links.length === 0 ? (
              <p className="share-note">{t('share.noLinks')}</p>
            ) : (
              links.map((s) => <ShareRow key={s.id} accountId={accountId} file={file} share={s} run={run} />)
            )}
          </>
        )}
      </div>
    </aside>
  )
}

function askPassword(title: string, onSubmit: (password: string) => Promise<unknown>): void {
  setApp({
    modal: {
      type: 'ask-name',
      title,
      placeholder: translate('files:share.password'),
      confirmLabel: translate('common:actions.save'),
      secret: true,
      onSubmit: async (password) => {
        try {
          await onSubmit(password)
        } catch (err) {
          showToast(errorText(err), 'error')
          return false
        }
      }
    }
  })
}

/** A search for whom to share with, by what's typed: those the server suggests (only `shareTypes` when
 *  given, and not those in `exclude`, as "shareType/shareWith") */
export function ShareSearch({
  accountId,
  itemType,
  shareTypes,
  exclude,
  placeholder,
  onPick
}: {
  accountId: string
  itemType: 'file' | 'folder' | 'principals'
  shareTypes?: number[]
  exclude?: string[]
  placeholder?: string
  onPick: (s: Sharee) => void
}) {
  const { t } = useTranslation('files')
  // As text: arrays made anew on each render would search again
  const kinds = shareTypes?.join(',')
  const left = (exclude ?? []).join('\n')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Sharee[]>([])
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const q = query.trim()
    if (!q) return setResults([])
    let current = true
    const timer = setTimeout(() => {
      nextcloud(accountId)
        .sharees(q, itemType)
        .then((r) => {
          if (!current) return
          setResults(
            r
              .filter((x) => !kinds || kinds.split(',').includes(String(x.shareType)))
              .filter((x) => !left.split('\n').includes(`${x.shareType}/${x.shareWith}`))
              .slice(0, 10)
          )
          setIndex(0)
        })
        .catch(() => current && setResults([]))
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [accountId, itemType, query, kinds, left])
  const pick = (s: Sharee | undefined): void => {
    if (!s) return
    setQuery('')
    setResults([])
    onPick(s)
  }
  return (
    <div className="share-search">
      <label className="files-search">
        <Search size={14} />
        <input
          placeholder={placeholder ?? t('share.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, results.length - 1))
            else if (e.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
            else if (e.key === 'Enter') pick(results[index])
            else if (e.key === 'Escape') setQuery('')
          }}
        />
      </label>
      {results.length > 0 && (
        <div className="share-results">
          {results.map((r, i) => (
            <button
              key={`${r.shareType}/${r.shareWith}`}
              className={`share-result${i === index ? ' selected' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => pick(r)}
            >
              <ShareIcon accountId={accountId} shareType={r.shareType} who={r.shareWith} />
              <span className="share-result-text">
                <span className="share-result-name">{r.label}</span>
                <span className="share-result-sub">
                  {shareKind(r.shareType)}
                  {r.sub && ` · ${r.sub}`}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ShareIcon({
  accountId,
  shareType,
  who
}: {
  accountId: string
  shareType: number
  who?: string | null
}) {
  const [failed, setFailed] = useState(false)
  if (shareType === ShareType.User && who && !failed)
    return (
      <span className="share-icon">
        <img src={media.userAvatar(accountId, who, 64)} alt="" onError={() => setFailed(true)} />
      </span>
    )
  const icon =
    shareType === ShareType.Link ? (
      <Link size={16} />
    ) : shareType === ShareType.Email ? (
      <Mail size={16} />
    ) : shareType === ShareType.Conversation ? (
      <MessagesSquare size={16} />
    ) : shareType === ShareType.Federated ? (
      <Globe size={16} />
    ) : shareType === ShareType.User ? (
      <User size={16} />
    ) : (
      <Users size={16} />
    )
  return <span className="share-icon">{icon}</span>
}

function ShareRow({
  accountId,
  file,
  share,
  run
}: {
  accountId: string
  file: FileRow
  share: FileShare
  run: (what: string, fn: () => Promise<unknown>) => Promise<boolean>
}) {
  const { t } = useTranslation(['files', 'common'])
  const [open, setOpen] = useState(false)
  const api = nextcloud(accountId)
  const link = share.share_type === ShareType.Link
  const linkLike = isLinkLike(share.share_type)
  const permissions = share.permissions ?? 1
  const access = accessOf(permissions, file.folder)
  const editable = share.can_edit !== false
  const name = link
    ? share.label || t('shareKind.link')
    : share.share_with_displayname || share.share_with || shareKind(share.share_type)
  const expires = expiryDate(share.expiration)
  const change = (what: string, c: ShareChange): void => void run(what, () => api.updateShare(share.id, c))

  return (
    <div className="share-row">
      <div className="share-row-main">
        <ShareIcon accountId={accountId} shareType={share.share_type} who={share.share_with} />
        <span className="share-row-text">
          <span className="share-row-name">{name}</span>
          <span className="share-row-sub">
            {shareKind(share.share_type)}
            {expires &&
              ` · ${t('share.until', { date: new Date(`${expires}T00:00`).toLocaleDateString(dateLocale()) })}`}
            {linkLike && share.password && ` · ${t('share.withPassword')}`}
            {share.uid_owner !== share.uid_file_owner &&
              share.displayname_owner &&
              ` · ${t('share.by', { name: share.displayname_owner })}`}
          </span>
        </span>
        {link && share.url && (
          <button
            className="icon-btn small"
            title={t('share.copyLink')}
            onClick={() => void copyText(share.url!, t('share.linkCopied'))}
          >
            <Copy size={15} />
          </button>
        )}
        <select
          className="input share-access"
          value={access}
          disabled={!editable}
          title={t('share.access')}
          onChange={(e) =>
            change(t('share.accessFailed'), {
              permissions: permissionsFor(
                e.target.value as Exclude<Access, 'custom'>,
                file.folder,
                mayReshare(permissions)
              )
            })
          }
        >
          {access === 'custom' && <option value="custom">{t('access.custom')}</option>}
          {accessChoices(share.share_type, file.folder).map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          className="icon-btn small"
          title={open ? t('share.fewerSettings') : t('share.moreSettings')}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
      {open && (
        <div className="share-details">
          {!linkLike && share.share_type !== ShareType.Conversation && (
            <label className="share-check">
              <input
                type="checkbox"
                checked={mayReshare(permissions)}
                disabled={!editable}
                onChange={(e) =>
                  change(t('share.reshareFailed'), {
                    permissions: e.target.checked ? permissions | 16 : permissions & ~16
                  })
                }
              />
              {t('share.reshare')}
            </label>
          )}
          <label className="share-field">
            <span>{t('share.expires')}</span>
            <input
              className="input"
              type="date"
              value={expires}
              disabled={!editable}
              min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}
              onChange={(e) => change(t('share.expiryFailed'), { expireDate: e.target.value })}
            />
            {expires && editable && (
              <button
                className="link-btn"
                onClick={() => change(t('share.expiryRemoveFailed'), { expireDate: '' })}
              >
                {t('share.never')}
              </button>
            )}
          </label>
          {linkLike && (
            <div className="share-field">
              <span>{t('share.password')}</span>
              <button
                className="link-btn"
                disabled={!editable}
                onClick={() =>
                  askPassword(
                    share.password ? t('share.newLinkPassword') : t('share.linkPassword'),
                    (password) =>
                      run(t('share.passwordFailed'), () => api.updateShare(share.id, { password }))
                  )
                }
              >
                {share.password ? t('common:actions.change') : t('share.setPassword')}
              </button>
              {share.password && editable && (
                <button
                  className="link-btn"
                  onClick={() => change(t('share.passwordRemoveFailed'), { password: '' })}
                >
                  {t('common:actions.remove')}
                </button>
              )}
            </div>
          )}
          {link && (
            <label className="share-field">
              <span>{t('share.name')}</span>
              <input
                className="input"
                placeholder={t('share.namePlaceholder')}
                defaultValue={share.label ?? ''}
                disabled={!editable}
                onBlur={(e) =>
                  e.target.value !== (share.label ?? '') &&
                  change(t('share.nameFailed'), { label: e.target.value })
                }
              />
            </label>
          )}
          {!link && share.share_type !== ShareType.Conversation && (
            <label className="share-field">
              <span>{t('share.note')}</span>
              <input
                className="input"
                placeholder={t('share.notePlaceholder')}
                defaultValue={share.note ?? ''}
                disabled={!editable}
                onBlur={(e) =>
                  e.target.value !== (share.note ?? '') &&
                  change(t('share.noteFailed'), { note: e.target.value })
                }
              />
            </label>
          )}
          {share.can_delete !== false && (
            <button
              className="ev-btn light danger share-stop"
              onClick={() =>
                setApp({
                  modal: {
                    type: 'confirm',
                    title: link ? t('share.deleteLinkTitle') : t('share.stopTitle', { name }),
                    body: link ? t('share.deleteLinkBody') : t('share.stopBody', { name, file: file.name }),
                    confirmLabel: link ? t('share.deleteLink') : t('share.stop'),
                    danger: true,
                    onConfirm: () => void run(t('share.stopFailed'), () => api.unshare(share.id))
                  }
                })
              }
            >
              <Trash2 size={15} /> {link ? t('share.deleteLink') : t('share.stop')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
