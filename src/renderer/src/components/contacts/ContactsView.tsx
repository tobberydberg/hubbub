import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BookUser,
  Briefcase,
  Cake,
  CalendarPlus,
  Globe,
  History,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  EyeOff,
  Filter,
  MailPlus,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
  Tag,
  Trash2,
  TriangleAlert,
  UserPlus,
  Video,
  X,
  UserRound
} from 'lucide-react'
import { media } from '@shared/ipc'
import {
  draftName,
  draftOf,
  inGroup,
  searchContacts,
  type Contact,
  type ContactDraft,
  type ContactValue
} from '@renderer/lib/contacts'
import { initials } from '@renderer/lib/messages'
import { useContacts, updateContacts, contactKey, type ContactsAccount } from '@renderer/store/contacts'
import { callPeople, openDirectMessage } from '@renderer/sync/actions'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import { VipToggle } from '../common/VipStar'
import { useDropTarget } from '../common/drop'
import { dropInContacts } from '@renderer/sync/drops'
import { openPerson } from '../common/ProfileCard'
import { writeTo } from '@renderer/sync/mail'
import { useCalendarAccess } from '@renderer/sync/calendar-access'
import { deleteContact, inviteToMeeting, saveContact, writableBooks } from '@renderer/sync/contact-book'
import { msBooks } from '@renderer/sync/ms-contacts'
import { useMsShown } from '@renderer/sync/microsoft'
import {
  addSuggestion,
  dismissSuggestion,
  forgetSuggestion,
  loadSuggestions
} from '@renderer/sync/contact-suggestions'
import { setApp, showToast } from '@renderer/store/app'
import { useMailRules } from '@renderer/store/mail-rules'
import { rulesFor, sendersOf } from '@renderer/lib/contact-rules'
import { editRuleInSettings, mailRules, takeOutOfRule } from '@renderer/sync/mail-rules'
import {
  findServerPerson,
  loadPersonCard,
  searchServerPeople,
  useEveryone
} from '@renderer/sync/server-people'
import { dateLocale } from '@renderer/lib/locale'
import { useRovingList } from '../common/roving'
import { DirectoryView } from './DirectoryView'

// Contacts: everyone (the people in your address books and on the server, as one list), with search; the
// one chosen on the right, with what you can do with them, or the form for writing a contact.

const EMAIL_TYPES = ['work', 'home', 'other']
const PHONE_TYPES = ['cell', 'work', 'home', 'other']
/** vCard TYPE values with a name in the window's language; others are shown as they are */
const TYPE_NAMES = ['work', 'home', 'other', 'cell', 'fax', 'pager'] as const
type TypeName = (typeof TYPE_NAMES)[number]
const isTypeName = (type: string): type is TypeName => (TYPE_NAMES as readonly string[]).includes(type)
/** Rows shown at first, and added each time the list is scrolled to its end */
const ROWS = 300

function shown(
  state: ContactsAccount | undefined,
  everyone: { all: Contact[]; server: Contact[] }
): Contact[] {
  const f = state?.filter ?? { kind: 'all' }
  if (f.kind === 'all') return everyone.all
  if (f.kind === 'server') return everyone.server
  // Your contacts in a book or a group, as they show in everyone
  const merged = new Map(everyone.all.map((c) => [contactKey(c), c]))
  return [...(state?.saved ?? []), ...Object.values(state?.ms ?? {}).flat()]
    .filter((c) => (f.kind === 'book' ? c.book === f.href : f.kind === 'group' && inGroup(c, f.name)))
    .map((c) => merged.get(contactKey(c)) ?? c)
}

/** The first letter a contact is listed under */
const letterOf = (c: Contact): string => {
  const l = c.name.trim().charAt(0).toLocaleUpperCase()
  return /\p{L}/u.test(l) ? l : '#'
}

export function ContactsView({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['contacts', 'common'])
  const state = useContacts((s) => s.accounts[accountId])
  const everyone = useEveryone(accountId)
  const hubContacts = useMsShown(accountId, 'contacts').onlyMs
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState(ROWS)
  const list = useMemo(() => {
    const base = shown(state, everyone)
    return query.trim() ? searchContacts(base, query, 200) : base
  }, [state, everyone, query])
  const open =
    everyone.all.find((c) => contactKey(c) === state?.open) ??
    everyone.server.find((c) => contactKey(c) === state?.open) ??
    state?.contacts.find((c) => contactKey(c) === state.open)
  const editing = state?.editing
  // Cards that couldn't be read, in the books shown: said, not left out silently
  const f = state?.filter ?? { kind: 'all' }
  const unreadable = Object.entries(state?.unreadable ?? {})
    .filter(([href]) => (f.kind === 'book' ? f.href === href : f.kind === 'all'))
    .map(([href, count]) => [state?.books?.find((b) => b.href === href)?.name ?? href, count] as const)
  const filterKey = JSON.stringify(state?.filter ?? null)
  const searchesServer =
    !state?.peopleState?.complete && (state?.filter.kind === 'all' || state?.filter.kind === 'server')

  // A new list or search starts at its top
  useEffect(() => setRows(ROWS), [filterKey, query])
  // Not all of the server's people read yet: the server is searched too
  useEffect(() => {
    if (!searchesServer || query.trim().length < 2) return
    const timer = setTimeout(() => void searchServerPeople(accountId, query).catch(() => undefined), 300)
    return () => clearTimeout(timer)
  }, [accountId, query, searchesServer])
  // Someone opened: a server user's card, or whether a contact of yours is on the server
  const openKey = open ? contactKey(open) : null
  useEffect(() => {
    if (!open) return
    if (open.userId && !open.href) void loadPersonCard(accountId, open.userId)
    else if (!open.userId && open.emails.length) void findServerPerson(accountId, open).catch(() => undefined)
    // Only when someone else is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, openKey])

  // A mail's sender or a person dragged here: a new contact with their name and address
  const drop = useDropTarget(['person', 'mail'], (item) => dropInContacts(accountId, item))
  // One Tab stop for the list: ↑ ↓ Home End, typing a name, Enter opens
  const roving = useRovingList({
    item: '.contacts-row',
    current: '.contacts-row.active',
    name: '.contacts-row-name'
  })
  if (state?.filter.kind === 'suggested') return <Suggestions accountId={accountId} />
  if (state?.filter.kind === 'directory') return <DirectoryView accountId={accountId} ms={state.filter.ms} />

  return (
    <main className={`center contacts-view${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      <div className="contacts-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input placeholder={t('list.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button title={t('list.clear')} onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="contacts-scroll" {...roving}>
          {unreadable.map(([book, count]) => (
            <p key={book} className="contacts-unreadable">
              <TriangleAlert size={15} />
              <span>{t('list.unreadable', { count, book })}</span>
            </p>
          ))}
          {!state?.books && !hubContacts ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !list.length ? (
            <div className="contacts-none">
              {query
                ? t('list.noMatch')
                : state?.filter.kind === 'server' && !state?.peopleState?.loading
                  ? t('list.searchServer')
                  : t('list.noneYet')}
            </div>
          ) : (
            list.slice(0, rows).map((c, i) => (
              <div key={contactKey(c)}>
                {!query && (i === 0 || letterOf(list[i - 1]) !== letterOf(c)) && (
                  <div className="contacts-letter">{letterOf(c)}</div>
                )}
                <button
                  className={`contacts-row${contactKey(c) === state?.open ? ' active' : ''}`}
                  onClick={() =>
                    updateContacts(accountId, (s) => {
                      s.open = contactKey(c)
                      s.editing = null
                    })
                  }
                >
                  <ContactAvatar accountId={accountId} contact={c} size={32} />
                  <span className="contacts-row-text">
                    <span className="contacts-row-name">{c.name}</span>
                    <span className="contacts-row-sub">
                      {[
                        c.emails[0]?.value,
                        c.nameFrom !== 'organization' && c.organization,
                        c.phones[0]?.value
                      ]
                        .filter((x) => x && x !== c.name)
                        .at(0) ?? ''}
                    </span>
                  </span>
                  {c.recent && state?.filter.kind !== 'book' && (
                    <span className="contacts-row-recent" title={t('list.recent')}>
                      <History size={14} />
                    </span>
                  )}
                </button>
              </div>
            ))
          )}
          {list.length > rows && <MoreRows onShow={() => setRows((n) => n + ROWS)} />}
          {searchesServer && query.trim().length >= 2 && (
            <div className="contacts-more-note">{t('list.alsoSearchingServer')}</div>
          )}
        </div>
      </div>
      <div className="contacts-detail">
        {editing === 'new' ? (
          <ContactForm accountId={accountId} key="new" />
        ) : open && editing === 'open' ? (
          <ContactForm accountId={accountId} contact={open} key={contactKey(open)} />
        ) : open ? (
          <ContactCard accountId={accountId} contact={open} />
        ) : (
          <div className="empty-state">
            <BookUser size={56} strokeWidth={1.5} />
            <h2>{t('common:apps.contacts')}</h2>
            <p>{t('list.emptyText')}</p>
          </div>
        )}
      </div>
    </main>
  )
}

/** The end of the rows shown: more are shown as it scrolls into view */
function MoreRows({ onShow }: { onShow: () => void }) {
  const { t } = useTranslation(['contacts', 'common'])
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!el) return
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onShow(), {
      rootMargin: '400px'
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

function ContactAvatar({ accountId, contact, size }: { accountId: string; contact: Contact; size: number }) {
  const [failed, setFailed] = useState(false)
  const src =
    contact.photo ??
    (contact.userId && !failed ? media.userAvatar(accountId, contact.userId, size * 2) : undefined)
  return (
    <span className="contacts-avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : /\p{L}/u.test(contact.name) ? (
        initials(contact.name)
      ) : contact.nameFrom === 'phone' ? (
        // A card known only by its number: a phone, not the number's first digits
        <Phone size={size * 0.45} />
      ) : (
        <UserRound size={size * 0.45} />
      )}
    </span>
  )
}

function ContactCard({ accountId, contact }: { accountId: string; contact: Contact }) {
  const { t } = useTranslation(['contacts', 'common'])
  const talk = useHasTalk(accountId)
  const calendar = useCalendarAccess(accountId)
  const writable = writableBooks(accountId).includes(contact.book)
  const email = contact.emails[0]?.value
  const external = (url: string) => () => void window.hubbub.app.openExternal(url)
  const mailOn = useFeature(accountId, 'mail')
  // With Mail on, writing happens in Hubbub; otherwise in the system's mail app
  const mailTo = (address: string) =>
    mailOn
      ? () => writeTo(accountId, [{ email: address, name: contact.name }])
      : external(`mailto:${address}`)
  return (
    <div className="contact-card">
      <div className="contact-head">
        <ContactAvatar accountId={accountId} contact={contact} size={72} />
        <div className="contact-head-text">
          <h2>
            {contact.name}{' '}
            <VipToggle
              accountId={accountId}
              who={{ userId: contact.userId ?? contact.linkedUser, email, name: contact.name }}
              label
            />
          </h2>
          {(contact.title || contact.organization) && (
            <div className="contact-sub">
              {[contact.title, contact.organization].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
        {writable && (
          <div className="contact-head-actions">
            <button
              className="icon-btn"
              title={t('common:actions.edit')}
              onClick={() => updateContacts(accountId, (s) => void (s.editing = 'open'))}
            >
              <Pencil size={17} />
            </button>
            <button
              className="icon-btn"
              title={t('common:actions.delete')}
              onClick={() => deleteContact(accountId, contact)}
            >
              <Trash2 size={17} />
            </button>
          </div>
        )}
      </div>
      <div className="pc-actions contact-actions">
        {contact.userId && talk && (
          <>
            <button className="ev-btn" onClick={() => void openDirectMessage(accountId, contact.userId!)}>
              <MessageSquare size={15} /> {t('card.message')}
            </button>
            <button
              className="ev-btn light"
              onClick={() => void callPeople(accountId, [{ id: contact.userId!, name: contact.name }])}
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
          <button className="ev-btn light" onClick={() => inviteToMeeting(accountId, contact)}>
            <CalendarPlus size={15} /> {t('card.meeting')}
          </button>
        )}
        {email && (
          <button
            className="ev-btn light"
            title={t('card.mailRuleTitle')}
            onClick={() =>
              setApp({
                modal: { type: 'senders-to-rule', accountId, addresses: contact.emails.map((e) => e.value) }
              })
            }
          >
            <Filter size={15} /> {t('card.mailRule')}
          </button>
        )}
        <button
          className="ev-btn light"
          title={t('card.everythingTitle')}
          onClick={() => openPerson(accountId, { userId: contact.userId, email, name: contact.name })}
        >
          <UserRound size={15} /> {t('card.everything')}
        </button>
      </div>
      <div className="contact-fields">
        {contact.emails.map((e) => (
          <Field key={`e${e.value}`} icon={<Mail size={16} />} type={e.type} onClick={mailTo(e.value)}>
            {e.value}
          </Field>
        ))}
        {contact.phones.map((p) => (
          <Field
            key={`p${p.value}`}
            icon={<Phone size={16} />}
            type={p.type}
            onClick={external(`tel:${p.value.replace(/\s+/g, '')}`)}
          >
            {p.value}
          </Field>
        ))}
        {contact.address && <Field icon={<MapPin size={16} />}>{contact.address}</Field>}
        {contact.website && (
          <Field
            icon={<Globe size={16} />}
            onClick={
              /^https?:\/\//i.test(contact.website)
                ? external(contact.website)
                : external(`https://${contact.website}`)
            }
          >
            {contact.website.replace(/^https?:\/\//i, '')}
          </Field>
        )}
        {contact.organization && <Field icon={<Briefcase size={16} />}>{contact.organization}</Field>}
        {contact.birthday && <Field icon={<Cake size={16} />}>{formatBirthday(contact.birthday)}</Field>}
        {contact.groups.length + (contact.memberOf?.length ?? 0) > 0 && (
          <Field icon={<Tag size={16} />}>
            <span className="contact-groups">
              {[...new Set([...contact.groups, ...(contact.memberOf ?? [])])].map((g) => (
                <span key={g} className="contact-group">
                  {g}
                </span>
              ))}
            </span>
          </Field>
        )}
        {contact.note && (
          <Field icon={<StickyNote size={16} />}>
            <span className="contact-note">{contact.note}</span>
          </Field>
        )}
      </div>
      {mailOn && contact.emails.length > 0 && <ContactRules accountId={accountId} contact={contact} />}
    </div>
  )
}

/** The mail rules that name the contact as a sender: to edit in Settings, or to take them out of */
function ContactRules({ accountId, contact }: { accountId: string; contact: Contact }) {
  const { t } = useTranslation(['contacts', 'common'])
  const state = useMailRules((s) => s.accounts[accountId])
  const addresses = contact.emails.map((e) => e.value)
  // Read once (a server without rules just shows none)
  useEffect(() => {
    if (!useMailRules.getState().accounts[accountId]) void mailRules(accountId).catch(() => undefined)
  }, [accountId])
  const rules = state?.status === 'ready' ? rulesFor(state.rules, addresses) : []
  if (!rules.length) return null
  return (
    <section className="contact-rules" aria-label={t('rules.title', { name: contact.name })}>
      <h3>{t('rules.title', { name: contact.name })}</h3>
      {rules.map((r) => {
        const { theirs, others } = sendersOf(r, addresses)
        return (
          <div key={r.id} className={`contact-rule${r.enabled ? '' : ' off'}`}>
            <span className="contact-rule-text">
              <span className="contact-rule-name">{r.name}</span>
              <span className="contact-rule-who">
                {others
                  ? t('rules.fromAndOthers', { email: theirs.join(', '), count: others })
                  : t('rules.fromOnly', { email: theirs.join(', ') })}
              </span>
            </span>
            <button className="link-btn" onClick={() => editRuleInSettings(accountId, r)}>
              {t('common:actions.edit')}
            </button>
            <button
              className="link-btn danger"
              disabled={state?.saving}
              title={t('rules.removeTitle', { name: contact.name })}
              onClick={() => takeOutOfRule(accountId, r, addresses, contact.name)}
            >
              {t('common:actions.remove')}
            </button>
          </div>
        )
      })}
      <p className="contact-rules-note">{t('rules.note', { name: contact.name })}</p>
    </section>
  )
}

function formatBirthday(b: string): string {
  const noYear = b.startsWith('--')
  const d = new Date(noYear ? `2000-${b.slice(2)}` : b)
  if (Number.isNaN(d.getTime())) return b
  return d.toLocaleDateString(dateLocale(), {
    day: 'numeric',
    month: 'long',
    year: noYear ? undefined : 'numeric'
  })
}

function Field({
  icon,
  type,
  onClick,
  children
}: {
  icon: React.ReactNode
  type?: string
  onClick?: () => void
  children: React.ReactNode
}) {
  const { t } = useTranslation(['contacts', 'common'])
  const body = (
    <>
      <span className="contact-field-icon">{icon}</span>
      <span className="contact-field-value">
        {children}
        {type && (
          <span className="contact-field-type"> · {isTypeName(type) ? t(`types.${type}`) : type}</span>
        )}
      </span>
    </>
  )
  return onClick ? (
    <button className="contact-field link" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="contact-field">{body}</div>
  )
}

function ContactForm({ accountId, contact }: { accountId: string; contact?: Contact }) {
  const { t } = useTranslation(['contacts', 'common'])
  const ms = useMsShown(accountId, 'contacts')
  const ownBooks = (useContacts((s) => s.accounts[accountId]?.books) ?? []).filter((b) => !b.generated)
  const books = [...(ms.onlyMs ? [] : ownBooks), ...msBooks(ms.accounts)]
  const groups = useContacts((s) => s.accounts[accountId]?.contacts) ?? []
  const known = [...new Set(groups.filter((c) => !c.recent && !c.userId).flatMap((c) => c.groups))]
  const newDraft = useContacts((s) => s.accounts[accountId]?.newDraft)
  const [draft, setDraft] = useState<ContactDraft>(() =>
    contact ? draftOf(contact) : (newDraft ?? draftOf(undefined))
  )
  const [book, setBook] = useState(contact?.book ?? books[0]?.href ?? '')
  const [groupText, setGroupText] = useState(draft.groups.join(', '))
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<ContactDraft>): void => setDraft((d) => ({ ...d, ...patch }))
  const cancel = (): void =>
    updateContacts(accountId, (s) => {
      s.editing = null
      s.newDraft = undefined
    })
  const save = async (): Promise<void> => {
    if (!draftName(draft)) return
    setSaving(true)
    const groupsList = groupText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean)
    const saved = await saveContact(accountId, contact, { ...draft, groups: groupsList }, book)
    setSaving(false)
    // A suggestion that became a contact
    const from = !contact ? newDraft?.emails[0]?.value : undefined
    if (saved && from) {
      forgetSuggestion(accountId, from)
      showToast(t('form.added', { name: draftName(draft) }))
    }
  }

  const listEditor = (
    label: string,
    addLabel: string,
    key: 'emails' | 'phones',
    types: string[],
    placeholder: string,
    inputType: string
  ) => (
    <div className="contact-form-group">
      <div className="contact-form-label">{label}</div>
      {draft[key].map((v: ContactValue, i) => (
        <div key={i} className="contact-form-line">
          <input
            className="input"
            type={inputType}
            placeholder={placeholder}
            value={v.value}
            onChange={(e) =>
              set({ [key]: draft[key].map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })
            }
          />
          <select
            className="input contact-form-type"
            value={v.type ?? ''}
            onChange={(e) =>
              set({
                [key]: draft[key].map((x, j) => (j === i ? { ...x, type: e.target.value || undefined } : x))
              })
            }
          >
            <option value="">—</option>
            {[...new Set([...types, ...(v.type ? [v.type] : [])])].map((type) => (
              <option key={type} value={type}>
                {isTypeName(type) ? t(`types.${type}`) : type}
              </option>
            ))}
          </select>
          <button
            className="icon-btn small"
            title={t('common:actions.remove')}
            onClick={() => set({ [key]: draft[key].filter((_, j) => j !== i) })}
          >
            <X size={15} />
          </button>
        </div>
      ))}
      <button
        className="link-btn contact-form-add"
        onClick={() => set({ [key]: [...draft[key], { value: '', type: types[0] }] })}
      >
        <Plus size={14} /> {addLabel}
      </button>
    </div>
  )

  const a = draft.address
  const setAddress = (patch: Partial<typeof a>): void => set({ address: { ...a, ...patch } })
  return (
    <div className="contact-card contact-form">
      <h2>{contact ? t('form.editTitle', { name: contact.name }) : t('form.newContact')}</h2>
      <div className="contact-form-grid">
        <label>
          <span className="contact-form-label">{t('form.firstName')}</span>
          <input
            className="input"
            autoFocus
            value={draft.firstName}
            onChange={(e) => set({ firstName: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">{t('form.lastName')}</span>
          <input
            className="input"
            value={draft.lastName}
            onChange={(e) => set({ lastName: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">{t('form.company')}</span>
          <input
            className="input"
            value={draft.organization}
            onChange={(e) => set({ organization: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">{t('form.title')}</span>
          <input className="input" value={draft.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
      </div>
      {listEditor(
        t('form.emails'),
        t('form.addEmail'),
        'emails',
        EMAIL_TYPES,
        t('form.emailPlaceholder'),
        'email'
      )}
      {listEditor(
        t('form.phones'),
        t('form.addPhone'),
        'phones',
        PHONE_TYPES,
        t('form.phonePlaceholder'),
        'tel'
      )}
      <div className="contact-form-group">
        <div className="contact-form-label">{t('form.address')}</div>
        <input
          className="input"
          placeholder={t('form.street')}
          value={a.street}
          onChange={(e) => setAddress({ street: e.target.value })}
        />
        <div className="contact-form-line">
          <input
            className="input contact-form-code"
            placeholder={t('form.postalCode')}
            value={a.code}
            onChange={(e) => setAddress({ code: e.target.value })}
          />
          <input
            className="input"
            placeholder={t('form.city')}
            value={a.city}
            onChange={(e) => setAddress({ city: e.target.value })}
          />
        </div>
        <div className="contact-form-line">
          <input
            className="input"
            placeholder={t('form.region')}
            value={a.region}
            onChange={(e) => setAddress({ region: e.target.value })}
          />
          <input
            className="input"
            placeholder={t('form.country')}
            value={a.country}
            onChange={(e) => setAddress({ country: e.target.value })}
          />
        </div>
      </div>
      <div className="contact-form-grid">
        <label>
          <span className="contact-form-label">{t('form.website')}</span>
          <input className="input" value={draft.website} onChange={(e) => set({ website: e.target.value })} />
        </label>
        <label>
          <span className="contact-form-label">{t('form.birthday')}</span>
          <input
            className="input"
            type="date"
            value={/^\d{4}-\d{2}-\d{2}$/.test(draft.birthday) ? draft.birthday : ''}
            onChange={(e) => set({ birthday: e.target.value })}
          />
        </label>
      </div>
      <label className="contact-form-group">
        <span className="contact-form-label">{t('form.groups')}</span>
        <input
          className="input"
          placeholder={t('form.groupsPlaceholder')}
          list={`contact-groups-${accountId}`}
          value={groupText}
          onChange={(e) => setGroupText(e.target.value)}
        />
        <datalist id={`contact-groups-${accountId}`}>
          {known.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </label>
      <label className="contact-form-group">
        <span className="contact-form-label">{t('form.note')}</span>
        <textarea
          className="input"
          rows={3}
          value={draft.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </label>
      {!contact && books.length > 1 && (
        <label className="contact-form-group">
          <span className="contact-form-label">{t('form.addressBook')}</span>
          <select className="input" value={book} onChange={(e) => setBook(e.target.value)}>
            {books.map((b) => (
              <option key={b.href} value={b.href}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="contact-form-buttons">
        <button className="btn btn-tertiary" onClick={cancel}>
          {t('common:actions.cancel')}
        </button>
        <button
          className="btn btn-primary"
          disabled={saving || !draftName(draft)}
          onClick={() => void save()}
        >
          {saving ? t('common:status.saving') : t('common:actions.save')}
        </button>
      </div>
    </div>
  )
}

/** Suggested contacts from mail: who writes to you most, to add as contacts or hide */
function Suggestions({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['contacts', 'common'])
  const state = useContacts((s) => s.accounts[accountId])
  const [query, setQuery] = useState('')
  const sug = state?.suggestions
  const q = query.trim().toLowerCase()
  const list = (sug?.list ?? []).filter(
    (s) => !q || s.address.includes(q) || (s.name ?? '').toLowerCase().includes(q)
  )
  const chosen = sug?.list?.find((s) => s.address === state?.suggestion)
  const most = sug?.list?.[0]?.count ?? 1
  const picked = (state?.picked ?? []).filter((a) => sug?.list?.some((s) => s.address === a))
  // One Tab stop for the list: ↑ ↓ Home End, typing a name, Enter opens
  const roving = useRovingList({
    item: '.contacts-row',
    current: '.contacts-row.active',
    name: '.contacts-row-name'
  })
  return (
    <main className="center contacts-view">
      <div className="contacts-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input
            placeholder={t('suggestions.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="suggest-head">
          <span>{t('suggestions.head')}</span>
          <button
            className="icon-btn small"
            title={t('suggestions.readAgain')}
            onClick={() => void loadSuggestions(accountId)}
          >
            <RefreshCw size={14} />
          </button>
        </div>
        {picked.length > 0 && (
          <div className="suggest-picked">
            <span>{t('suggestions.chosen', { count: picked.length })}</span>
            <button
              className="ev-btn light"
              onClick={() => setApp({ modal: { type: 'senders-to-rule', accountId, addresses: picked } })}
            >
              <Filter size={14} /> {t('suggestions.addToRule')}
            </button>
            <button
              className="icon-btn small"
              title={t('list.clear')}
              onClick={() =>
                updateContacts(accountId, (c) => {
                  c.picked = []
                })
              }
            >
              <X size={14} />
            </button>
          </div>
        )}
        <div className="contacts-scroll" {...roving}>
          {!sug || sug.list === null ? (
            <div className="contacts-none">{t('suggestions.reading')}</div>
          ) : sug.error ? (
            <div className="contacts-none error">{sug.error}</div>
          ) : !list.length ? (
            <div className="contacts-none">{q ? t('suggestions.noMatch') : t('suggestions.none')}</div>
          ) : (
            list.map((s) => (
              <button
                key={s.address}
                className={`contacts-row${s.address === state?.suggestion ? ' active' : ''}`}
                onClick={() =>
                  updateContacts(accountId, (c) => {
                    c.suggestion = s.address
                    c.editing = null
                  })
                }
              >
                <input
                  type="checkbox"
                  className="suggest-pick"
                  title={t('suggestions.pick')}
                  checked={picked.includes(s.address)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    updateContacts(accountId, (c) => {
                      const now = c.picked ?? []
                      c.picked = e.target.checked ? [...now, s.address] : now.filter((a) => a !== s.address)
                    })
                  }
                />
                <span className="contacts-avatar" style={{ width: 32, height: 32, fontSize: 12 }}>
                  {initials(s.name || s.address)}
                </span>
                <span className="contacts-row-text">
                  <span className="contacts-row-name">{s.name || s.address}</span>
                  <span className="contacts-row-sub">{s.name ? s.address : ''}</span>
                </span>
                <span className="suggest-count" title={t('suggestions.mails', { count: s.count })}>
                  <span
                    className="suggest-bar"
                    style={{ width: `${Math.max(8, (s.count / most) * 100)}%` }}
                  />
                  {s.count}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
      <div className="contacts-detail">
        {state?.editing === 'new' ? (
          <ContactForm accountId={accountId} key={`new-${state.newDraft?.emails[0]?.value ?? ''}`} />
        ) : chosen ? (
          <div className="contact-card">
            <div className="contact-head">
              <span className="contacts-avatar" style={{ width: 72, height: 72, fontSize: 27 }}>
                {initials(chosen.name || chosen.address)}
              </span>
              <div className="contact-head-text">
                <h2>{chosen.name || chosen.address}</h2>
                <div className="contact-sub">{chosen.address}</div>
              </div>
            </div>
            <p className="suggest-why">
              {t('suggestions.why', {
                count: chosen.count,
                date: new Date(chosen.last).toLocaleDateString(dateLocale(), { dateStyle: 'medium' })
              })}
            </p>
            <div className="pc-actions contact-actions">
              <button className="ev-btn" onClick={() => addSuggestion(accountId, chosen)}>
                <UserPlus size={15} /> {t('suggestions.addAsContact')}
              </button>
              <button
                className="ev-btn light"
                onClick={() => void window.hubbub.app.openExternal(`mailto:${chosen.address}`)}
              >
                <Mail size={15} /> {t('card.email')}
              </button>
              <button
                className="ev-btn light"
                onClick={() =>
                  setApp({ modal: { type: 'senders-to-rule', accountId, addresses: [chosen.address] } })
                }
              >
                <Filter size={15} /> {t('card.mailRule')}
              </button>
              <button className="ev-btn light" onClick={() => dismissSuggestion(accountId, chosen.address)}>
                <EyeOff size={15} /> {t('suggestions.dontSuggest')}
              </button>
            </div>
          </div>
        ) : (
          <div className="empty-state">
            <MailPlus size={56} strokeWidth={1.5} />
            <h2>{t('suggestions.emptyTitle')}</h2>
            <p>{t('suggestions.emptyText')}</p>
          </div>
        )}
      </div>
    </main>
  )
}
