import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { BookUser, Building2, Cloud, ExternalLink, History, MailPlus, Plus, Tag, Users } from 'lucide-react'
import { useApp } from '@renderer/store/app'
import { useContacts, updateContacts, type ContactsFilter } from '@renderer/store/contacts'
import { loadAddressBooks, writableBooks } from '@renderer/sync/contact-book'
import { loadSuggestions } from '@renderer/sync/contact-suggestions'
import { usePrefs } from '@renderer/store/prefs'
import { CallWidget } from '../calls/CallWidget'
import { useEveryone } from '@renderer/sync/server-people'
import { useMsShown } from '@renderer/sync/microsoft'
import { loadMsContacts, msBooks } from '@renderer/sync/ms-contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { PartSettingsButton } from '../common/PartSettings'
import { DirectoryItem } from './DirectoryItem'

// Contacts' sidebar: a new contact, and which contacts to show: everyone (your contacts and the people on
// the server), one address book, the people on the server, or a group.

const same = (a: ContactsFilter, b: ContactsFilter): boolean => JSON.stringify(a) === JSON.stringify(b)

export function ContactsSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['contacts', 'common'])
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const state = useContacts((s) => s.accounts[accountId])
  const ms = useMsShown(accountId, 'contacts')
  const directories = useMsShown(accountId, 'directory').accounts
  // In a Microsoft account's hub, its contacts alone (read whatever the server's address books do)
  const msLoaded = useContacts((s) => ms.accounts.every((id) => !!s.accounts[accountId]?.ms?.[id]))
  const loaded = ms.onlyMs ? msLoaded : !!state?.books

  useEffect(() => {
    if (!state?.books) void loadAddressBooks(accountId)
    else void loadMsContacts(accountId)
  }, [accountId, state?.books])
  useEffect(() => {
    if (ms.onlyMs) void loadMsContacts(accountId)
  }, [accountId, ms.onlyMs])

  const msErrors = useMicrosoft((s) =>
    ms.accounts
      .map((id) => s.errors[`${id}/contacts`])
      .filter(Boolean)
      .join(' · ')
  )
  const hubName = useMicrosoft((s) => (ms.onlyMs ? s.accounts.find((a) => a.id === s.hub)?.name : undefined))
  const saved = [...(state?.saved ?? []), ...Object.values(state?.ms ?? {}).flat()]
  const everyone = useEveryone(accountId)
  const people = state?.peopleState
  const filter = state?.filter ?? { kind: 'all' }
  // Groups of your own contacts (Nextcloud files the recently contacted under a group of their own)
  const groups = [...new Set((state?.saved ?? []).filter((c) => !c.recent).flatMap((c) => c.groups))].sort(
    (a, b) => a.localeCompare(b)
  )
  const count = (f: ContactsFilter): number =>
    f.kind === 'suggested'
      ? (state?.suggestions?.list?.length ?? 0)
      : f.kind === 'all'
        ? everyone.all.length
        : f.kind === 'server'
          ? everyone.server.length
          : saved.filter((c) =>
              f.kind === 'book' ? c.book === f.href : f.kind === 'group' && c.groups.includes(f.name)
            ).length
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
        <span className="sidebar-header-title static">{hubName ?? label}</span>
        <PartSettingsButton part="contacts" />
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
          <Plus size={16} /> {t('sidebar.newContact')}
        </button>
        <div className="cal-section">
          <div className="cal-section-title">{t('common:apps.contacts')}</div>
          {item({ kind: 'all' }, <BookUser size={16} />, t('sidebar.allContacts'))}
          {(ms.onlyMs ? [] : (state?.books ?? []))
            .filter((b) => !b.generated)
            .map((b) => item({ kind: 'book', href: b.href }, <Users size={16} />, b.name))}
          {!ms.onlyMs &&
            (state?.books ?? []).some((b) => b.generated === 'recent') &&
            item(
              { kind: 'book', href: state!.books!.find((b) => b.generated === 'recent')!.href },
              <History size={16} />,
              t('sidebar.recentlyContacted')
            )}
          {!ms.onlyMs &&
            item(
              { kind: 'server' },
              <Building2 size={16} />,
              label ? t('sidebar.peopleOn', { server: label }) : t('sidebar.peopleOnThisServer')
            )}
          {!ms.onlyMs &&
            suggestions &&
            item({ kind: 'suggested' }, <MailPlus size={16} />, t('sidebar.suggestedFromMail'))}
        </div>
        {(ms.accounts.length > 0 || directories.length > 0) && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.microsoft')}</div>
            {msBooks(ms.accounts).map((b) =>
              item({ kind: 'book', href: b.href }, <Cloud size={16} />, b.name)
            )}
            {directories.map((id) => (
              <DirectoryItem
                key={id}
                accountId={accountId}
                ms={id}
                many={directories.length > 1}
                active={filter.kind === 'directory' && filter.ms === id}
              />
            ))}
          </div>
        )}
        {!ms.onlyMs && groups.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.groups')}</div>
            {groups.map((g) => item({ kind: 'group', name: g }, <Tag size={16} />, g))}
          </div>
        )}
        {people?.loading && (
          <p className="cal-side-note">
            {label ? t('sidebar.readingPeopleOn', { server: label }) : t('sidebar.readingPeople')}{' '}
            {everyone.server.length || ''}
          </p>
        )}
        {people?.error && (
          <p className="cal-side-note error">{t('sidebar.peopleError', { error: people.error })}</p>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        {msErrors && (
          <p className="cal-side-note error">{t('sidebar.microsoftError', { error: msErrors })}</p>
        )}
        {!ms.onlyMs && (
          <button
            className="cal-side-link"
            onClick={() =>
              void window.hubbub.app.openNextcloud(
                accountId,
                `${serverUrl.replace(/\/+$/, '')}/apps/contacts/`
              )
            }
          >
            <ExternalLink size={13} /> {t('sidebar.openInNextcloud')}
          </button>
        )}
      </div>
      <CallWidget />
    </aside>
  )
}
