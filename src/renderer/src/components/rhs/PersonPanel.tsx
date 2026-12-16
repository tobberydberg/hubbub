import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video
} from 'lucide-react'
import { FolderIcon } from '../common/FolderIcon'
import type { MailSummary } from '@shared/mail'
import type { CurrentAbsence } from '@renderer/api/talk'
import type { CalendarEvent } from '@renderer/lib/caldav'
import type { Contact } from '@renderer/lib/contacts'
import { shortName } from '@renderer/lib/mail-compose'
import type { SharedBetween } from '@renderer/lib/person'
import { STATUS_LABEL } from '@renderer/lib/status'
import { setApp } from '@renderer/store/app'
import { absenceOf, absenceUntil } from '@renderer/sync/absence'
import { callPeople, openDirectMessage, openRoom } from '@renderer/sync/actions'
import { openEvent } from '@renderer/sync/calendar'
import { contactByEmail } from '@renderer/sync/contacts'
import { useFeature, useHasTalk } from '@renderer/sync/features'
import { openFile } from '@renderer/sync/file-browser'
import { writeTo } from '@renderer/sync/mail'
import {
  directChat,
  emailsOf,
  filesWith,
  mailWith,
  meetingsWithPerson,
  openMailMessage,
  type DirectChat,
  type Person
} from '@renderer/sync/person'
import { loadPersonCard, type PersonCard } from '@renderer/sync/status'
import { Avatar } from '../common/Avatar'
import { VipToggle } from '../common/VipStar'
import { dateLocale } from '@renderer/lib/locale'

// The person view, beside whatever shows: who someone is (their status, or that they're away), what you
// can do (message, mail, call, invite to a meeting), and what you have with them: mail, your direct
// messages and calls, files shared between you, and meetings. Each part loads by itself when the view
// opens, and shows only when it's on and has something.

const when = (ms: number): string => {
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

const meetingTime = (e: CalendarEvent): string =>
  new Date(e.start).toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(e.allDay ? {} : { hour: '2-digit', minute: '2-digit' })
  })

/** Something loaded for the view: undefined while it loads, null when it doesn't apply */
function useLoad<T>(load: () => Promise<T | null>, deps: unknown[]): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    let current = true
    setValue(undefined)
    load().then(
      (v) => current && setValue(v),
      () => current && setValue(null)
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

function Section({ title, value, children }: { title: string; value: unknown; children: ReactNode }) {
  if (value === null || (Array.isArray(value) && !value.length)) return null
  return (
    <section className="person-section">
      <h4>{title}</h4>
      {value === undefined ? <div className="spinner small" /> : children}
    </section>
  )
}

export function PersonPanel({ accountId, person }: { accountId: string; person: Person }) {
  const { t } = useTranslation('chat')
  const mailOn = useFeature(accountId, 'mail')
  const callsOn = useFeature(accountId, 'calls')
  const talk = useHasTalk(accountId)
  const key = `${accountId}/${person.userId ?? ''}/${person.email ?? ''}`
  const card = useLoad<PersonCard>(
    () => (person.userId ? loadPersonCard(accountId, person.userId) : Promise.resolve(null)),
    [key]
  )
  const absence = useLoad<CurrentAbsence>(
    () => (person.userId ? absenceOf(accountId, person.userId) : Promise.resolve(null)),
    [key]
  )
  const contact = useLoad<Contact>(
    async () => (person.email ? ((await contactByEmail(accountId, person.email)) ?? null) : null),
    [key]
  )
  const emails = useLoad<string[]>(() => emailsOf(accountId, person), [key])
  const mail = useLoad<MailSummary[]>(
    () => (emails ? mailWith(accountId, emails) : new Promise(() => undefined)),
    [key, emails?.join(',')]
  )
  const chat = useLoad<DirectChat>(
    () => (person.userId ? directChat(accountId, person.userId) : Promise.resolve(null)),
    [key]
  )
  const files = useLoad<SharedBetween[]>(
    () => (person.userId ? filesWith(accountId, person.userId) : Promise.resolve(null)),
    [key]
  )
  const meetings = useLoad<{ next: CalendarEvent[]; recent: CalendarEvent[] }>(
    () => (emails ? meetingsWithPerson(accountId, emails) : new Promise(() => undefined)),
    [key, emails?.join(',')]
  )

  const name = card?.profile?.displayname || contact?.name || person.name
  const status = card?.status
  const email = emails?.[0] ?? person.email
  const sub = [card?.profile?.role, card?.profile?.organisation, contact?.title, contact?.organization]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="rhs-body person-panel">
      <div className="person-head">
        <Avatar
          accountId={accountId}
          userId={person.userId}
          name={name}
          size={64}
          status={status?.status ?? null}
        />
        <div className="person-who">
          <div className="person-name">{name}</div>
          {sub && <div className="person-sub">{sub}</div>}
          {person.userId && status && (
            <div className="person-sub">
              {STATUS_LABEL[status.status] ?? status.status}
              {status.message ? ` · ${status.icon ?? ''} ${status.message}` : ''}
            </div>
          )}
          {!person.userId && email && <div className="person-sub">{email}</div>}
        </div>
        <VipToggle
          accountId={accountId}
          who={{ userId: person.userId, email: email ?? person.email, name }}
          label
        />
      </div>
      {absence && (
        <div className="pc-absence">
          <div className="pc-absence-title">
            <CalendarOff size={15} />
            <span>
              {t('person.outOfOffice', { until: absenceUntil(absence.endDate) })}
              {absence.shortMessage ? ` · ${absence.shortMessage}` : ''}
            </span>
          </div>
        </div>
      )}
      <div className="pc-actions person-actions">
        {person.userId && talk && (
          <button className="ev-btn" onClick={() => void openDirectMessage(accountId, person.userId!)}>
            <MessageSquare size={15} /> {t('person.message')}
          </button>
        )}
        {email && (
          <button
            className="ev-btn light"
            onClick={() =>
              mailOn
                ? writeTo(accountId, [{ email, name }])
                : void window.hubbub.app.openExternal(`mailto:${email}`)
            }
          >
            <Mail size={15} /> {t('person.mail')}
          </button>
        )}
        {person.userId && talk && (
          <button
            className="ev-btn light"
            onClick={() => void callPeople(accountId, [{ id: person.userId!, name }])}
          >
            <Video size={15} /> {t('person.call')}
          </button>
        )}
        {email && (
          <button
            className="ev-btn light"
            onClick={() =>
              setApp({
                modal: {
                  type: 'event-edit',
                  accountId,
                  template: {
                    title: '',
                    location: '',
                    description: '',
                    reminder: null,
                    attendees: [{ name, email }]
                  }
                }
              })
            }
          >
            <CalendarPlus size={15} /> {t('person.meeting')}
          </button>
        )}
      </div>

      {mailOn && (
        <Section title={t('person.mail')} value={mail}>
          {mail?.map((m) => (
            <button
              key={`${m.account}/${m.folder}/${m.id}`}
              className="person-row"
              onClick={() => email && void openMailMessage(accountId, m, email)}
            >
              <Mail size={14} />
              <span className="person-row-main">
                <span className="person-row-title">{m.subject || t('person.noSubject')}</span>
                <span className="person-row-sub">
                  {m.from.some((f) => emails?.includes(f.email.toLowerCase()))
                    ? t('person.from', { name: shortName(m.from[0]) })
                    : t('person.fromYou')}
                </span>
              </span>
              <span className="person-row-date">{when(m.date)}</span>
            </button>
          ))}
        </Section>
      )}

      {chat !== null && (
        <Section title={t('person.directMessages')} value={chat === undefined ? undefined : chat.messages}>
          {chat?.messages
            .slice()
            .reverse()
            .map((m) => (
              <button key={m.id} className="person-row" onClick={() => openRoom(accountId, chat.token)}>
                <MessageSquare size={14} />
                <span className="person-row-main">
                  <span className="person-row-sub">
                    {m.actorId === person.userId ? name : t('reactions.you')}
                  </span>
                  <span className="person-row-text">{m.message.slice(0, 160)}</span>
                </span>
                <span className="person-row-date">{when(m.timestamp * 1000)}</span>
              </button>
            ))}
        </Section>
      )}

      {callsOn && chat !== null && (
        <Section title={t('person.calls')} value={chat === undefined ? undefined : chat.calls}>
          {chat?.calls.map((c) => (
            <div key={`${c.token}/${c.id}`} className="person-row static">
              {c.direction === 'missed' ? (
                <PhoneMissed size={14} />
              ) : c.direction === 'outgoing' ? (
                <PhoneOutgoing size={14} />
              ) : c.direction === 'incoming' ? (
                <PhoneIncoming size={14} />
              ) : (
                <Phone size={14} />
              )}
              <span className="person-row-main">
                <span className="person-row-title">
                  {c.direction === 'missed'
                    ? t('person.missedCall')
                    : c.direction === 'unanswered'
                      ? t('person.notAnswered')
                      : c.direction === 'outgoing'
                        ? t('person.youCalled')
                        : t('person.theyCalled', { name: c.startedBy.name })}
                </span>
                {c.duration ? (
                  <span className="person-row-sub">
                    {t('booking.minutes', { minutes: Math.max(1, Math.round(c.duration / 60)) })}
                  </span>
                ) : null}
              </span>
              <span className="person-row-date">{when(c.startedAt * 1000)}</span>
            </div>
          ))}
        </Section>
      )}

      {files !== null && (
        <Section title={t('person.files')} value={files}>
          {files?.map(({ share, byThem }) => {
            const path = byThem ? share.file_target : share.path
            const fileName = path.split('/').filter(Boolean).pop() ?? path
            return (
              <button
                key={share.id}
                className="person-row"
                onClick={() =>
                  void openFile(accountId, {
                    path,
                    name: fileName,
                    folder: share.item_type === 'folder',
                    fileId: String(share.file_source),
                    mime: share.mimetype,
                    hasPreview: !!share.has_preview,
                    shareable: true
                  })
                }
              >
                {share.item_type === 'folder' ? (
                  <FolderIcon size={16} badge="shared" />
                ) : (
                  <FileText size={14} />
                )}
                <span className="person-row-main">
                  <span className="person-row-title">{fileName}</span>
                  <span className="person-row-sub">
                    {byThem ? t('person.sharedBy', { name }) : t('person.sharedByYou')}
                  </span>
                </span>
                <span className="person-row-date">{when(share.stime * 1000)}</span>
              </button>
            )
          })}
        </Section>
      )}

      {meetings !== null && (
        <Section
          title={t('person.meetings')}
          value={meetings === undefined ? undefined : [...meetings.next, ...meetings.recent]}
        >
          {meetings &&
            [...meetings.next, ...meetings.recent].map((e) => (
              <button key={e.id} className="person-row" onClick={() => openEvent(accountId, e)}>
                <CalendarDays size={14} />
                <span className="person-row-main">
                  <span className="person-row-title">{e.title || t('person.noTitle')}</span>
                  <span className="person-row-sub">
                    {e.start > Date.now() ? t('person.next', { time: meetingTime(e) }) : meetingTime(e)}
                  </span>
                </span>
              </button>
            ))}
        </Section>
      )}
    </div>
  )
}
