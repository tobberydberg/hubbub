import { useEffect, useMemo, useState } from 'react'
import {
  BookUser,
  Briefcase,
  Cake,
  CalendarPlus,
  Globe,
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
  UserPlus,
  Video,
  X,
  UserRound
} from 'lucide-react'
import { media } from '@shared/ipc'
import {
  draftName,
  draftOf,
  searchContacts,
  type Contact,
  type ContactDraft,
  type ContactValue
} from '@renderer/lib/contacts'
import { initials } from '@renderer/lib/messages'
import { useContacts, updateContacts, contactKey, type ContactsAccount } from '@renderer/store/contacts'
import { callPeople, openDirectMessage } from '@renderer/sync/actions'
import { useFeature } from '@renderer/sync/features'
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
import {
  findServerPerson,
  loadPersonCard,
  searchServerPeople,
  useEveryone
} from '@renderer/sync/server-people'
import { dateLocale } from '@renderer/lib/locale'

// Contacts: everyone (the people in your address books and on the server, as one list), with search; the
// one chosen on the right, with what you can do with them, or the form for writing a contact.

const EMAIL_TYPES = ['work', 'home', 'other']
const PHONE_TYPES = ['cell', 'work', 'home', 'other']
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
    .filter((c) => (f.kind === 'book' ? c.book === f.href : f.kind === 'group' && c.groups.includes(f.name)))
    .map((c) => merged.get(contactKey(c)) ?? c)
}

/** The first letter a contact is listed under */
const letterOf = (c: Contact): string => {
  const l = c.name.trim().charAt(0).toLocaleUpperCase()
  return /\p{L}/u.test(l) ? l : '#'
}

export function ContactsView({ accountId }: { accountId: string }) {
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
  const filterKey = JSON.stringify(state?.filter ?? null)
  const searchesServer =
    !state?.peopleState?.complete && (state?.filter.kind === 'all' || state?.filter.kind === 'server')

  // A new list or search starts at its top
  useEffect(() => setRows(ROWS), [filterKey, query])
  // Not all of the server's people read yet: the server is searched too
  useEffect(() => {
    if (!searchesServer || query.trim().length < 2) return
    const t = setTimeout(() => void searchServerPeople(accountId, query).catch(() => undefined), 300)
    return () => clearTimeout(t)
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
  if (state?.filter.kind === 'suggested') return <Suggestions accountId={accountId} />

  return (
    <main className={`center contacts-view${drop.over ? ' drop-target' : ''}`} {...drop.props}>
      <div className="contacts-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input placeholder="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button title="Clear" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <div className="contacts-scroll">
          {!state?.books && !hubContacts ? (
            <div className="empty-state">
              <div className="spinner" />
            </div>
          ) : !list.length ? (
            <div className="contacts-none">
              {query
                ? 'No contact matches'
                : state?.filter.kind === 'server' && !state?.peopleState?.loading
                  ? 'Search to find people on this server'
                  : 'No contacts here yet'}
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
                      {c.emails[0]?.value ?? c.organization ?? c.phones[0]?.value ?? ''}
                    </span>
                  </span>
                </button>
              </div>
            ))
          )}
          {list.length > rows && <MoreRows onShow={() => setRows((n) => n + ROWS)} />}
          {searchesServer && query.trim().length >= 2 && (
            <div className="contacts-more-note">Also searching the server…</div>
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
            <h2>Contacts</h2>
            <p>Choose someone on the left, or add a new contact.</p>
          </div>
        )}
      </div>
    </main>
  )
}

/** The end of the rows shown: more are shown as it scrolls into view */
function MoreRows({ onShow }: { onShow: () => void }) {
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
      Loading more…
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
      {src ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} /> : initials(contact.name)}
    </span>
  )
}

function ContactCard({ accountId, contact }: { accountId: string; contact: Contact }) {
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
              title="Edit"
              onClick={() => updateContacts(accountId, (s) => void (s.editing = 'open'))}
            >
              <Pencil size={17} />
            </button>
            <button className="icon-btn" title="Delete" onClick={() => deleteContact(accountId, contact)}>
              <Trash2 size={17} />
            </button>
          </div>
        )}
      </div>
      <div className="pc-actions contact-actions">
        {contact.userId && (
          <>
            <button className="ev-btn" onClick={() => void openDirectMessage(accountId, contact.userId!)}>
              <MessageSquare size={15} /> Message
            </button>
            <button
              className="ev-btn light"
              onClick={() => void callPeople(accountId, [{ id: contact.userId!, name: contact.name }])}
            >
              <Video size={15} /> Call
            </button>
          </>
        )}
        {email && (
          <button className="ev-btn light" onClick={mailTo(email)}>
            <Mail size={15} /> Email
          </button>
        )}
        {email && calendar !== 'off' && calendar !== 'view' && (
          <button className="ev-btn light" onClick={() => inviteToMeeting(accountId, contact)}>
            <CalendarPlus size={15} /> Meeting
          </button>
        )}
        {email && (
          <button
            className="ev-btn light"
            title="Sort their mail with a mail rule"
            onClick={() =>
              setApp({
                modal: { type: 'senders-to-rule', accountId, addresses: contact.emails.map((e) => e.value) }
              })
            }
          >
            <Filter size={15} /> Mail rule…
          </button>
        )}
        <button
          className="ev-btn light"
          title="Mail, messages, calls, files and meetings with them"
          onClick={() => openPerson(accountId, { userId: contact.userId, email, name: contact.name })}
        >
          <UserRound size={15} /> Everything with them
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
        {contact.groups.length > 0 && (
          <Field icon={<Tag size={16} />}>
            <span className="contact-groups">
              {contact.groups.map((g) => (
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
    </div>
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
  const body = (
    <>
      <span className="contact-field-icon">{icon}</span>
      <span className="contact-field-value">
        {children}
        {type && <span className="contact-field-type"> · {type}</span>}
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
      showToast(`${draftName(draft)} is in your contacts now`)
    }
  }

  const listEditor = (
    label: string,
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
            {[...new Set([...types, ...(v.type ? [v.type] : [])])].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            className="icon-btn small"
            title="Remove"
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
        <Plus size={14} /> Add {label.toLowerCase().replace(/s$/, '')}
      </button>
    </div>
  )

  const a = draft.address
  const setAddress = (patch: Partial<typeof a>): void => set({ address: { ...a, ...patch } })
  return (
    <div className="contact-card contact-form">
      <h2>{contact ? `Edit ${contact.name}` : 'New contact'}</h2>
      <div className="contact-form-grid">
        <label>
          <span className="contact-form-label">First name</span>
          <input
            className="input"
            autoFocus
            value={draft.firstName}
            onChange={(e) => set({ firstName: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">Last name</span>
          <input
            className="input"
            value={draft.lastName}
            onChange={(e) => set({ lastName: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">Company</span>
          <input
            className="input"
            value={draft.organization}
            onChange={(e) => set({ organization: e.target.value })}
          />
        </label>
        <label>
          <span className="contact-form-label">Title</span>
          <input className="input" value={draft.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
      </div>
      {listEditor('Emails', 'emails', EMAIL_TYPES, 'name@example.com', 'email')}
      {listEditor('Phones', 'phones', PHONE_TYPES, '+46 70 123 45 67', 'tel')}
      <div className="contact-form-group">
        <div className="contact-form-label">Address</div>
        <input
          className="input"
          placeholder="Street"
          value={a.street}
          onChange={(e) => setAddress({ street: e.target.value })}
        />
        <div className="contact-form-line">
          <input
            className="input contact-form-code"
            placeholder="Postal code"
            value={a.code}
            onChange={(e) => setAddress({ code: e.target.value })}
          />
          <input
            className="input"
            placeholder="City"
            value={a.city}
            onChange={(e) => setAddress({ city: e.target.value })}
          />
        </div>
        <div className="contact-form-line">
          <input
            className="input"
            placeholder="Region"
            value={a.region}
            onChange={(e) => setAddress({ region: e.target.value })}
          />
          <input
            className="input"
            placeholder="Country"
            value={a.country}
            onChange={(e) => setAddress({ country: e.target.value })}
          />
        </div>
      </div>
      <div className="contact-form-grid">
        <label>
          <span className="contact-form-label">Website</span>
          <input className="input" value={draft.website} onChange={(e) => set({ website: e.target.value })} />
        </label>
        <label>
          <span className="contact-form-label">Birthday</span>
          <input
            className="input"
            type="date"
            value={/^\d{4}-\d{2}-\d{2}$/.test(draft.birthday) ? draft.birthday : ''}
            onChange={(e) => set({ birthday: e.target.value })}
          />
        </label>
      </div>
      <label className="contact-form-group">
        <span className="contact-form-label">Groups</span>
        <input
          className="input"
          placeholder="Separated by commas"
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
        <span className="contact-form-label">Note</span>
        <textarea
          className="input"
          rows={3}
          value={draft.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </label>
      {!contact && books.length > 1 && (
        <label className="contact-form-group">
          <span className="contact-form-label">Address book</span>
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
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={saving || !draftName(draft)}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

/** Suggested contacts from mail: who writes to you most, to add as contacts or hide */
function Suggestions({ accountId }: { accountId: string }) {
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
  return (
    <main className="center contacts-view">
      <div className="contacts-list">
        <label className="files-search contacts-search">
          <Search size={14} />
          <input placeholder="Search suggestions" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="suggest-head">
          <span>Who writes to you most, from the last 6 months of your inbox</span>
          <button
            className="icon-btn small"
            title="Read the mail again"
            onClick={() => void loadSuggestions(accountId)}
          >
            <RefreshCw size={14} />
          </button>
        </div>
        {picked.length > 0 && (
          <div className="suggest-picked">
            <span>{picked.length} chosen</span>
            <button
              className="ev-btn light"
              onClick={() => setApp({ modal: { type: 'senders-to-rule', accountId, addresses: picked } })}
            >
              <Filter size={14} /> Add to a mail rule…
            </button>
            <button
              className="icon-btn small"
              title="Clear"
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
        <div className="contacts-scroll">
          {!sug || sug.list === null ? (
            <div className="contacts-none">Reading who sent you mail…</div>
          ) : sug.error ? (
            <div className="contacts-none error">{sug.error}</div>
          ) : !list.length ? (
            <div className="contacts-none">
              {q ? 'No suggestion matches' : 'No suggestions: you know everyone who writes to you.'}
            </div>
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
                  title="Choose, to add several to a mail rule"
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
                <span className="suggest-count" title={`${s.count} ${s.count === 1 ? 'mail' : 'mails'}`}>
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
              Sent you {chosen.count} {chosen.count === 1 ? 'mail' : 'mails'} in the last 6 months, the latest
              on {new Date(chosen.last).toLocaleDateString(dateLocale(), { dateStyle: 'medium' })}. Not in
              your contacts yet.
            </p>
            <div className="pc-actions contact-actions">
              <button className="ev-btn" onClick={() => addSuggestion(accountId, chosen)}>
                <UserPlus size={15} /> Add as contact
              </button>
              <button
                className="ev-btn light"
                onClick={() => void window.hubbub.app.openExternal(`mailto:${chosen.address}`)}
              >
                <Mail size={15} /> Email
              </button>
              <button
                className="ev-btn light"
                onClick={() =>
                  setApp({ modal: { type: 'senders-to-rule', accountId, addresses: [chosen.address] } })
                }
              >
                <Filter size={15} /> Mail rule…
              </button>
              <button className="ev-btn light" onClick={() => dismissSuggestion(accountId, chosen.address)}>
                <EyeOff size={15} /> Don’t suggest
              </button>
            </div>
          </div>
        ) : (
          <div className="empty-state">
            <MailPlus size={56} strokeWidth={1.5} />
            <h2>Suggested contacts</h2>
            <p>
              People who send you mail and aren’t in your contacts, the most mails first. Add them with one
              click.
            </p>
          </div>
        )}
      </div>
    </main>
  )
}
