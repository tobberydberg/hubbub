import { useEffect } from 'react'
import { BookUser, Building2, ExternalLink, History, MailPlus, Plus, Tag, Users } from 'lucide-react'
import { useApp } from '@renderer/store/app'
import { useContacts, updateContacts, type ContactsFilter } from '@renderer/store/contacts'
import { loadAddressBooks, writableBooks } from '@renderer/sync/contact-book'
import { loadSuggestions } from '@renderer/sync/contact-suggestions'
import { usePrefs } from '@renderer/store/prefs'
import { CallWidget } from '../calls/CallWidget'
import { useEveryone } from '@renderer/sync/server-people'

// Contacts' sidebar: a new contact, and which contacts to show: everyone (your contacts and the people on
// the server), one address book, the people on the server, or a group.

const same = (a: ContactsFilter, b: ContactsFilter): boolean => JSON.stringify(a) === JSON.stringify(b)

export function ContactsSidebar({ accountId }: { accountId: string }) {
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const state = useContacts((s) => s.accounts[accountId])
  const loaded = !!state?.books

  useEffect(() => {
    if (!loaded) void loadAddressBooks(accountId)
  }, [accountId, loaded])

  const saved = state?.saved ?? []
  const everyone = useEveryone(accountId)
  const people = state?.peopleState
  const filter = state?.filter ?? { kind: 'all' }
  // Groups of your own contacts (Nextcloud files the recently contacted under a group of their own)
  const groups = [...new Set(saved.filter((c) => !c.recent).flatMap((c) => c.groups))].sort((a, b) =>
    a.localeCompare(b)
  )
  const count = (f: ContactsFilter): number =>
    f.kind === 'suggested'
      ? (state?.suggestions?.list?.length ?? 0)
      : f.kind === 'all'
        ? everyone.all.length
        : f.kind === 'server'
          ? everyone.server.length
          : saved.filter((c) => (f.kind === 'book' ? c.book === f.href : c.groups.includes(f.name))).length
  const show = (f: ContactsFilter) => () => {
    updateContacts(accountId, (c) => {
      c.filter = f
    })
    // Read once when first shown (reading the mail takes a moment)
    if (f.kind === 'suggested' && !state?.suggestions) void loadSuggestions(accountId)
  }
  const suggestions = usePrefs((s) => !!s.contactSuggestions[accountId])
  const item = (f: ContactsFilter, icon: React.ReactNode, name: string) => (
    <button
      key={JSON.stringify(f)}
      className={`cal-item${same(filter, f) ? ' active' : ''}`}
      onClick={show(f)}
    >
      {icon}
      <span className="cal-item-name">{name}</span>
      {loaded && (f.kind !== 'suggested' || state?.suggestions?.list) && (
        <span className="cal-item-count">{count(f)}</span>
      )}
    </button>
  )

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-header-title static">{label}</span>
      </div>
      <div className="sidebar-scroll cal-side ws-side">
        <button
          className="cal-new"
          disabled={!writableBooks(accountId).length}
          onClick={() =>
            updateContacts(accountId, (c) => {
              c.editing = 'new'
              c.newDraft = undefined
              c.open = null
              if (c.filter.kind === 'suggested') c.filter = { kind: 'all' }
            })
          }
        >
          <Plus size={16} /> New contact
        </button>
        <div className="cal-section">
          <div className="cal-section-title">Contacts</div>
          {item({ kind: 'all' }, <BookUser size={16} />, 'All contacts')}
          {(state?.books ?? [])
            .filter((b) => !b.generated)
            .map((b) => item({ kind: 'book', href: b.href }, <Users size={16} />, b.name))}
          {(state?.books ?? []).some((b) => b.generated === 'recent') &&
            item(
              { kind: 'book', href: state!.books!.find((b) => b.generated === 'recent')!.href },
              <History size={16} />,
              'Recently contacted'
            )}
          {item({ kind: 'server' }, <Building2 size={16} />, `People on ${label ?? 'this server'}`)}
          {suggestions && item({ kind: 'suggested' }, <MailPlus size={16} />, 'Suggested from mail')}
        </div>
        {groups.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">Groups</div>
            {groups.map((g) => item({ kind: 'group', name: g }, <Tag size={16} />, g))}
          </div>
        )}
        {people?.loading && (
          <p className="cal-side-note">
            Reading the people on {label ?? 'the server'}… {everyone.server.length || ''}
          </p>
        )}
        {people?.error && (
          <p className="cal-side-note error">The people on the server couldn’t be read: {people.error}</p>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        <button
          className="cal-side-link"
          onClick={() =>
            void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/contacts/`)
          }
        >
          <ExternalLink size={13} /> Open Contacts in Nextcloud
        </button>
      </div>
      <CallWidget />
    </aside>
  )
}
