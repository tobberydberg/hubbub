import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import {
  CalendarDays,
  Contact,
  FolderOpen,
  ListTodo,
  Mail,
  MessagesSquare,
  Search,
  StickyNote,
  type LucideIcon
} from 'lucide-react'
import { FolderIcon } from './common/FolderIcon'
import { media } from '@shared/ipc'
import { SEARCH_PARTS, searchedParts, type SearchPart } from '@renderer/lib/search-parts'
import type { AccountState } from '@renderer/store/app'
import { usePrefs } from '@renderer/store/prefs'
import { searchPart, type PartResult, type SearchHit } from '@renderer/sync/global-search'
import { useSearchProviders } from '@renderer/sync/search'
import { openSearch } from './rhs/Rhs'

// The search at the top of the window, across Hubbub's parts: as you type, each part covered (Settings →
// Features) is searched at once, and its results show under it as they come. Chips narrow one search to
// a part. Enter, with no result chosen, searches messages with filters in the right-hand panel, as before.

const ICONS: Record<SearchPart, LucideIcon> = {
  messages: MessagesSquare,
  mail: Mail,
  files: FolderOpen,
  calendar: CalendarDays,
  contacts: Contact,
  notes: StickyNote,
  tasks: ListTodo
}

/** How long typing pauses before searching */
const PAUSE = 300

export function GlobalSearch({ account }: { account: AccountState }) {
  const { t } = useTranslation()
  const accountId = account.info.id
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [chip, setChip] = useState<SearchPart | null>(null)
  const [results, setResults] = useState<{ term: string; parts: Partial<Record<SearchPart, PartResult>> }>({
    term: '',
    parts: {}
  })
  const [chosen, setChosen] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const chosenParts = usePrefs((s) => s.searchParts)
  const features = usePrefs((s) => s.features)
  // … of those the server has (the Tasks app, Notes, …)
  const providers = useSearchProviders(accountId)
  // … and conversations and messages only where there's Talk
  const talk = useHasTalk(accountId)
  // … and mail where the server has some
  const mail = useFeature(accountId, 'mail')
  const parts = useMemo(
    () =>
      searchedParts(chosenParts, features).filter((p) => {
        if (p === 'messages') return talk
        if (p === 'mail') return mail
        const provider = SEARCH_PARTS.find((x) => x.id === p)?.provider
        return !provider || !providers || providers.some((x) => x.id === provider)
      }),
    [chosenParts, features, providers, talk, mail]
  )
  const term = query.trim()

  useEffect(() => {
    const focus = (): void => inputRef.current?.focus()
    window.addEventListener('hubbub:focus-search', focus)
    return () => window.removeEventListener('hubbub:focus-search', focus)
  }, [])

  // Each part asked at once; answers to an earlier search (or server) are dropped
  useEffect(() => {
    setChosen(-1)
    if (term.length < 2) {
      setResults({ term: '', parts: {} })
      return
    }
    let current = true
    setResults({ term, parts: {} })
    const requests: string[] = []
    const timer = setTimeout(() => {
      for (const part of parts) {
        const requestId = crypto.randomUUID()
        requests.push(requestId)
        void searchPart(accountId, part, term, requestId).then(
          (r) =>
            current && setResults((s) => (s.term === term ? { term, parts: { ...s.parts, [part]: r } } : s))
        )
      }
    }, PAUSE)
    return () => {
      current = false
      clearTimeout(timer)
      // Searches no longer wanted stop on the server
      for (const id of requests) void window.hubbub.abortRequest(id).catch(() => undefined)
    }
  }, [accountId, term, parts])

  // A chip narrows one search: a new one (after clearing the box) is of all parts again
  useEffect(() => setChip((c) => (c && (!term || !parts.includes(c)) ? null : c)), [parts, term])

  const shown = parts.filter((p) => !chip || p === chip)
  const groups = shown.map((part) => ({ part, result: results.parts[part] }))
  const hits: SearchHit[] = groups.flatMap((g) => g.result?.hits ?? [])
  const searching = groups.some((g) => !g.result)
  const close = (): void => {
    setOpen(false)
    setChosen(-1)
  }
  const pick = (hit: SearchHit): void => {
    hit.open()
    close()
    inputRef.current?.blur()
  }
  const searchMessages = (): void => {
    openSearch(accountId, query)
    close()
    inputRef.current?.blur()
  }

  let index = -1
  return (
    <div className="gh-search-box">
      <Search size={14} />
      <input
        ref={inputRef}
        placeholder={t('search.placeholder', { server: account.info.label })}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            if (!hits.length) return
            const step = e.key === 'ArrowDown' ? 1 : -1
            // Past the last (or first) back to none chosen
            setChosen((i) => {
              const next = i + step
              return next >= hits.length ? -1 : next < -1 ? hits.length - 1 : next
            })
            return
          }
          if (e.key === 'Enter') {
            const hit = hits[chosen] ?? (parts.includes('messages') ? undefined : hits[0])
            if (hit) pick(hit)
            else if (term && talk) searchMessages()
          }
          if (e.key === 'Escape') {
            setQuery('')
            close()
            e.currentTarget.blur()
          }
        }}
      />
      {open && term.length >= 2 && (
        // Kept from taking the focus, so a click opens the result before the box closes
        <div className="gsearch" role="listbox" onMouseDown={(e) => e.preventDefault()}>
          <div className="gsearch-chips">
            <button className={`gsearch-chip${chip === null ? ' on' : ''}`} onClick={() => setChip(null)}>
              {t('search.all')}
            </button>
            {parts.map((p) => (
              <button
                key={p}
                className={`gsearch-chip${chip === p ? ' on' : ''}`}
                onClick={() => setChip(chip === p ? null : p)}
              >
                {SEARCH_PARTS.find((x) => x.id === p)?.name}
              </button>
            ))}
          </div>
          <div className="gsearch-results">
            {groups.map(({ part, result }) => {
              if (result && !result.hits.length && !result.error) return null
              const Icon = ICONS[part]
              return (
                <div key={part} className="gsearch-group">
                  <div className="gsearch-head">
                    {SEARCH_PARTS.find((x) => x.id === part)?.name}
                    {!result && <span className="spinner small" />}
                  </div>
                  {result?.error && (
                    <div className="gsearch-error">{t('search.failed', { error: result.error })}</div>
                  )}
                  {result?.hits.map((hit) => {
                    index++
                    const i = index
                    return (
                      <button
                        key={hit.key}
                        className={`gsearch-hit${i === chosen ? ' chosen' : ''}`}
                        role="option"
                        aria-selected={i === chosen}
                        onMouseEnter={() => setChosen(i)}
                        onClick={() => pick(hit)}
                      >
                        {hit.thumbnail ? (
                          <img
                            className="gsearch-thumb"
                            src={media.serverImage(accountId, hit.thumbnail)}
                            alt=""
                          />
                        ) : hit.folder ? (
                          <span className="gsearch-icon folder">
                            <FolderIcon size={22} />
                          </span>
                        ) : (
                          <span className="gsearch-icon">
                            <Icon size={16} />
                          </span>
                        )}
                        <span className="gsearch-text">
                          <span className="gsearch-title">{hit.title}</span>
                          {hit.sub && <span className="gsearch-sub">{hit.sub}</span>}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
            {!searching && !hits.length && !groups.some((g) => g.result?.error) && (
              <div className="gsearch-none">{t('search.noResults', { term })}</div>
            )}
          </div>
          {(!chip || chip === 'messages') && parts.includes('messages') && (
            <button className="gsearch-more" onClick={searchMessages}>
              <Search size={14} /> {t('search.messagesWithFilters', { term })}
              <kbd>↵</kbd>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
