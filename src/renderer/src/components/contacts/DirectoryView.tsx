import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Briefcase,
  Building,
  Building2,
  CalendarPlus,
  Info,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  UserRound,
  Video,
  X
} from 'lucide-react'
import { directoryContact, type DirectoryPerson } from '@renderer/lib/ms-directory'
import { initials } from '@renderer/lib/messages'
import { updateContacts } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { callPeople, openDirectMessage } from '@renderer/sync/actions'
import { useCalendarAccess } from '@renderer/sync/calendar-access'
import { inviteToMeeting } from '@renderer/sync/contact-book'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import { writeTo } from '@renderer/sync/mail'
import { msAccountsOf, msErrorText } from '@renderer/sync/microsoft'
import {
  directoryPage,
  personDetails,
  serverUserByEmail,
  useDirectoryPhoto,
  useOrgName
} from '@renderer/sync/ms-directory'
import { openPerson } from '../common/ProfileCard'
import { useRovingList } from '../common/roving'

// A Microsoft account's company directory in Contacts: everyone in the organization by name, a page at a
// time as the list scrolls (a large organization is never read whole), or those found by what's typed.
// Read-only. Someone opened shows what the directory tells of them, with what the People API knows of
// those you work with, and what you can do: write to them, invite them, and chat or call with them when
// they're on the Nextcloud server too (found by their address).

const DEBOUNCE = 300

interface ListState {
  query: string
  people: DirectoryPerson[]
  next?: string
  count?: number
  loading: boolean
  error?: string
}

/** The first page of everyone, kept while Hubbub runs, so coming back shows it at once */
const firstPages = new Map<string, ListState>()

export function DirectoryView({ accountId, ms }: { accountId: string; ms: string }) {
  const { t } = useTranslation(['contacts', 'common'])
  const usable = useMicrosoft(() => msAccountsOf(accountId, 'directory').some((a) => a.id === ms))
  const org = useOrgName(ms)
  const [query, setQuery] = useState('')
  const [list, setList] = useState<ListState>(
    () => firstPages.get(ms) ?? { query: '', people: [], loading: true }
  )
  const [open, setOpen] = useState<DirectoryPerson | null>(null)
  const asked = useRef(0)

  // Turned off (or signed out) meanwhile: back to everyone
  useEffect(() => {
    if (!usable)
      updateContacts(accountId, (c) => {
        c.filter = { kind: 'all' }
      })
  }, [accountId, usable])

  // What's typed, after a pause (everyone when it's cleared)
  useEffect(() => {
    const term = query.trim()
    const kept = !term ? firstPages.get(ms) : undefined
    if (kept) {
      asked.current++
      setList(kept)
      return
    }
    const run = ++asked.current
    setList((l) => ({ ...l, query: term, loading: true, error: undefined }))
    const timer = setTimeout(
      () =>
        void directoryPage(ms, term).then(
          (page) => {
            if (run !== asked.current) return
            const state = { query: term, ...page, loading: false }
            if (!term) firstPages.set(ms, state)
            setList(state)
          },
          (err: unknown) =>
            run === asked.current &&
            setList({ query: term, people: [], loading: false, error: msErrorText(err) })
        ),
      term ? DEBOUNCE : 0
    )
    return () => clearTimeout(timer)
  }, [ms, query])

  const more = useCallback(() => {
    if (!list.next || list.loading) return
    const run = asked.current
    setList((l) => ({ ...l, loading: true }))
    void directoryPage(ms, list.query, list.next).then(
      (page) =>
        run === asked.current &&
        setList((l) => {
          const seen = new Set(l.people.map((p) => p.id))
          const state = {
            ...l,
            people: [...l.people, ...page.people.filter((p) => !seen.has(p.id))],
            next: page.next,
            loading: false
          }
          if (!l.query) firstPages.set(ms, state)
          return state
        }),
      (err: unknown) =>
        run === asked.current && setList((l) => ({ ...l, loading: false, error: msErrorText(err) }))
    )
  }, [ms, list])

  const roving = useRovingList({
    item: '.contacts-row',
    current: '.contacts-row.active',
    name: '.contacts-row-name'
  })
  const title = org ? t('msPeople.directoryOf', { org }) : t('msPeople.directory')

  return (
    <main className="center contacts-view ms-directory">
      <div className="contacts-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input
            placeholder={t('msPeople.search')}
            aria-label={t('msPeople.searchIn', { name: title })}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button title={t('list.clear')} onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="contacts-scroll" {...roving}>
          {list.people.map((p) => (
            <button
              key={p.id}
              className={`contacts-row${open?.id === p.id ? ' active' : ''}`}
              onClick={() => setOpen(p)}
            >
              <DirectoryAvatar ms={ms} person={p} size={32} />
              <span className="contacts-row-text">
                <span className="contacts-row-name">{p.name}</span>
                <span className="contacts-row-sub">{p.email ?? ''}</span>
              </span>
            </button>
          ))}
          {list.error ? (
            <div className="contacts-none error">{t('msPeople.error', { error: list.error })}</div>
          ) : list.loading ? (
            <div className="contacts-more-note">{t('msPeople.reading')}</div>
          ) : !list.people.length ? (
            <div className="contacts-none">{list.query ? t('msPeople.noMatch') : t('msPeople.empty')}</div>
          ) : list.next ? (
            <MoreRows onShow={more} />
          ) : null}
        </div>
      </div>
      <div className="contacts-detail">
        {open ? (
          <DirectoryCard key={open.id} accountId={accountId} ms={ms} person={open} org={org} />
        ) : (
          <div className="empty-state">
            <Building2 size={56} strokeWidth={1.5} />
            <h2>{title}</h2>
            <p>
              {list.count !== undefined && !list.query
                ? t('msPeople.emptyTextCount', { count: list.count })
                : t('msPeople.emptyText')}
            </p>
          </div>
        )}
      </div>
    </main>
  )
}

/** The end of the list: the next page is read as it scrolls into view */
function MoreRows({ onShow }: { onShow: () => void }) {
  const { t } = useTranslation('contacts')
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!el) return
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onShow(), {
      rootMargin: '300px'
    })
    seen.observe(el)
    return () => seen.disconnect()
  }, [el, onShow])
  return (
    <div ref={setEl} className="contacts-more-note">
      {t('list.loadingMore')}
    </div>
  )
}

/** Their picture, read once it's in view; else the initials of their name */
function DirectoryAvatar({ ms, person, size }: { ms: string; person: DirectoryPerson; size: number }) {
  const [el, setEl] = useState<HTMLSpanElement | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!el || visible) return
    const seen = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setVisible(true)
    )
    seen.observe(el)
    return () => seen.disconnect()
  }, [el, visible])
  const src = useDirectoryPhoto(ms, person.id, visible)
  return (
    <span
      ref={setEl}
      className="contacts-avatar"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? <img src={src} alt="" /> : initials(person.name)}
    </span>
  )
}

function DirectoryCard({
  accountId,
  ms,
  person,
  org
}: {
  accountId: string
  ms: string
  person: DirectoryPerson
  org: string | null
}) {
  const { t } = useTranslation(['contacts', 'common'])
  const [p, setP] = useState(person)
  const [userId, setUserId] = useState<string | undefined>()
  const talk = useHasTalk(accountId)
  const calendar = useCalendarAccess(accountId)
  const mailOn = useFeature(accountId, 'mail')
  const email = p.email

  useEffect(() => {
    let current = true
    void personDetails(ms, person).then((d) => current && setP(d))
    if (person.email)
      void serverUserByEmail(accountId, person.email)
        .then((id) => current && setUserId(id))
        .catch(() => undefined)
    return () => {
      current = false
    }
  }, [accountId, ms, person])

  const external = (url: string) => () => void window.hubbub.app.openExternal(url)
  const mailTo = (address: string) =>
    mailOn ? () => writeTo(accountId, [{ email: address, name: p.name }]) : external(`mailto:${address}`)
  const fields: { icon: React.ReactNode; value: string; type?: string; onClick?: () => void }[] = [
    ...(email ? [{ icon: <Mail size={16} />, value: email, onClick: mailTo(email) }] : []),
    ...p.phones.map((x) => ({
      icon: <Phone size={16} />,
      value: x.value,
      type: x.type,
      onClick: external(`tel:${x.value.replace(/\s+/g, '')}`)
    })),
    ...(p.department ? [{ icon: <Building size={16} />, value: p.department }] : []),
    ...(p.office ? [{ icon: <MapPin size={16} />, value: p.office }] : []),
    ...(p.company ? [{ icon: <Briefcase size={16} />, value: p.company }] : [])
  ]

  return (
    <div className="contact-card">
      <div className="contact-head">
        <DirectoryAvatar ms={ms} person={p} size={72} />
        <div className="contact-head-text">
          <h2>{p.name}</h2>
          {(p.title || p.department) && (
            <div className="contact-sub">{[p.title, p.department].filter(Boolean).join(' · ')}</div>
          )}
        </div>
      </div>
      <div className="pc-actions contact-actions">
        {userId && talk && (
          <>
            <button className="ev-btn" onClick={() => void openDirectMessage(accountId, userId)}>
              <MessageSquare size={15} /> {t('card.message')}
            </button>
            <button
              className="ev-btn light"
              onClick={() => void callPeople(accountId, [{ id: userId, name: p.name }])}
            >
              <Video size={15} /> {t('card.call')}
            </button>
          </>
        )}
        {email && (
          <button className="ev-btn light" onClick={mailTo(email)}>
            <Mail size={15} /> {t('card.email')}
          </button>
        )}
        {email && calendar !== 'off' && calendar !== 'view' && (
          <button
            className="ev-btn light"
            onClick={() => inviteToMeeting(accountId, directoryContact(p, `ms-directory:${ms}`))}
          >
            <CalendarPlus size={15} /> {t('card.meeting')}
          </button>
        )}
        <button
          className="ev-btn light"
          title={t('card.everythingTitle')}
          onClick={() => openPerson(accountId, { userId, email, name: p.name })}
        >
          <UserRound size={15} /> {t('card.everything')}
        </button>
      </div>
      <div className="contact-fields">
        {fields.map((f) => {
          const body = (
            <>
              <span className="contact-field-icon">{f.icon}</span>
              <span className="contact-field-value">
                {f.value}
                {f.type && <span className="contact-field-type"> · {t(`types.${phoneType(f.type)}`)}</span>}
              </span>
            </>
          )
          return f.onClick ? (
            <button key={f.value} className="contact-field link" onClick={f.onClick}>
              {body}
            </button>
          ) : (
            <div key={f.value} className="contact-field">
              {body}
            </div>
          )
        })}
      </div>
      <p className="ms-directory-note">
        <Info size={14} /> {org ? t('msPeople.readOnlyOf', { org }) : t('msPeople.readOnly')}{' '}
        {!p.workedWith && t('msPeople.basicOnly')}
      </p>
    </div>
  )
}

/** The phone types with a name in the window's language (as for contacts) */
const PHONE_TYPES = ['work', 'cell', 'home', 'fax', 'pager', 'other'] as const
const phoneType = (type: string): (typeof PHONE_TYPES)[number] =>
  (PHONE_TYPES as readonly string[]).includes(type) ? (type as (typeof PHONE_TYPES)[number]) : 'other'
