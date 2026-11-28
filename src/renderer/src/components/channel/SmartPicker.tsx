import { useState } from 'react'
import { ChevronLeft, Link2, Search, UserRound } from 'lucide-react'
import type { ReferenceProvider } from '@shared/talk-types'
import { useApp } from '@renderer/store/app'
import { usePeopleSearch } from '@renderer/sync/people'
import { entryUrl, useReferenceProviders, useSearch } from '@renderer/sync/search'
import { Avatar } from '../common/Avatar'
import { Popover, type Anchor } from '../common/Menu'

// Nextcloud's Smart Picker in the message box: find something on the server (a file, a Deck card, a
// conversation, a person, whatever its apps offer) and put its link in the message, where it shows as a
// preview, as in Talk on the web. Pickers that need the app's own window (AI, GIFs with their own
// dialog) are left out.

interface Choice {
  id: string
  title: string
  /** The unified search provider that finds its items, or people for the profile picker */
  search: string | 'people'
}

function choicesOf(providers: ReferenceProvider[]): Choice[] {
  return providers.flatMap((p): Choice[] => {
    if (p.id === 'profile_picker') return [{ id: p.id, title: 'People', search: 'people' }]
    if (p.id === 'files') return [{ id: p.id, title: p.title, search: 'files' }]
    const search = p.search_providers_ids?.[0]
    return search ? [{ id: p.id, title: p.title, search }] : []
  })
}

export function SmartPicker({
  accountId,
  anchor,
  onClose,
  onPick
}: {
  accountId: string
  anchor: Anchor
  onClose: () => void
  onPick: (url: string) => void
}) {
  const providers = useReferenceProviders(accountId)
  const [choice, setChoice] = useState<Choice | null>(null)
  const choices = providers ? choicesOf(providers) : null

  return (
    <Popover anchor={anchor} onClose={onClose} className="popover smart-picker">
      {!choice ? (
        <>
          <div className="smart-picker-title">Insert a link from Nextcloud</div>
          {!choices ? (
            <div className="smart-picker-empty">
              <span className="spinner small" />
            </div>
          ) : !choices.length ? (
            <div className="smart-picker-empty">This server has nothing to pick from.</div>
          ) : (
            choices.map((c) => (
              <button key={c.id} className="menu-item" onClick={() => setChoice(c)}>
                {c.search === 'people' ? <UserRound size={18} /> : <Link2 size={18} />}
                <span>{c.title}</span>
              </button>
            ))
          )}
        </>
      ) : (
        <Finder accountId={accountId} choice={choice} onBack={() => setChoice(null)} onPick={onPick} />
      )}
    </Popover>
  )
}

function Finder({
  accountId,
  choice,
  onBack,
  onPick
}: {
  accountId: string
  choice: Choice
  onBack: () => void
  onPick: (url: string) => void
}) {
  const [term, setTerm] = useState('')
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl.replace(/\/+$/, '') ?? '')
  const people = choice.search === 'people'
  const found = useSearch(accountId, people ? null : choice.search, term)
  const person = usePeopleSearch(people ? accountId : undefined, term)

  return (
    <>
      <div className="smart-picker-head">
        <button className="icon-btn small" title="Back" onClick={onBack}>
          <ChevronLeft size={16} />
        </button>
        <span>{choice.title}</span>
      </div>
      <label className="smart-picker-search">
        <Search size={14} />
        <input autoFocus placeholder="Search…" value={term} onChange={(e) => setTerm(e.target.value)} />
        {!people && found.loading && <span className="spinner small" />}
      </label>
      <div className="smart-picker-list">
        {people
          ? person.people.slice(0, 12).map((p) => (
              <button
                key={p.id}
                className="smart-picker-item"
                onClick={() => onPick(`${server}/u/${encodeURIComponent(p.id)}`)}
              >
                <Avatar accountId={accountId} userId={p.id} name={p.name} size={24} />
                <span className="spi-text">
                  <span className="spi-title">{p.name}</span>
                  {p.subline && <span className="spi-sub">{p.subline}</span>}
                </span>
              </button>
            ))
          : found.entries.map((e, i) => (
              <button
                key={`${e.resourceUrl}-${i}`}
                className="smart-picker-item"
                onClick={() => onPick(entryUrl(accountId, e))}
              >
                <span className="spi-text">
                  <span className="spi-title">{e.title}</span>
                  {e.subline && <span className="spi-sub">{e.subline}</span>}
                </span>
              </button>
            ))}
        {!people && term.trim().length >= 2 && !found.loading && !found.entries.length && (
          <div className="smart-picker-empty">{found.error ?? 'Nothing found.'}</div>
        )}
        {!people && term.trim().length < 2 && <div className="smart-picker-empty">Type to search.</div>}
      </div>
    </>
  )
}
