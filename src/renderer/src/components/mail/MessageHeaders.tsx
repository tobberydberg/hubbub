import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, Copy, FileText, Mail, UserPlus, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MailAddress, MailBody, MailSummary } from '@shared/mail'
import { formatAddress, shortName } from '@renderer/lib/mail-compose'
import { distinctAddresses, replyToShown, shortList } from '@renderer/lib/mail-headers'
import { dateLocale } from '@renderer/lib/locale'
import { contactsOf } from '@renderer/store/contacts'
import { copyText, showView } from '@renderer/sync/actions'
import { addSuggestion } from '@renderer/sync/contact-suggestions'
import { featureOn } from '@renderer/sync/features'
import { writeTo } from '@renderer/sync/mail'
import { Menu, MenuItem, MenuTitle, anchorFrom, useMenuState } from '../common/Menu'
import { showHeaders } from './MailMenus'

// Who a message is to, above it: a short line ("to Anna, Ben, Carl +64 more") that opens to every
// address, From, Reply-To, To, Cc and Bcc, wrapping however many there are. Each address says who it is
// when pointed at, and offers what can be done with it; the header lines as they came are a click away.

/** Everyone the message is to, once each, in the order of To, Cc and Bcc */
function recipientsOf(m: MailSummary, body?: MailBody) {
  const to = distinctAddresses(m.to)
  const cc = distinctAddresses(m.cc)
  const bcc = distinctAddresses(body?.bcc ?? [])
  return { to, cc, bcc, everyone: distinctAddresses([...to, ...cc, ...bcc]) }
}

/** The short line: "to Anna, Ben, Carl +64 more", which opens the details below the message's header */
export function MessageRecipients({
  m,
  body,
  open,
  onToggle
}: {
  m: MailSummary
  body?: MailBody
  open: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation('mail')
  const { bcc, everyone } = recipientsOf(m, body)
  const { shown, more } = shortList(everyone)
  const names = (list: MailAddress[]): string => list.map(shortName).join(', ')
  const hidden = shown.filter((a) => bcc.includes(a))
  const seen = shown.filter((a) => !bcc.includes(a))
  return (
    <button
      className="mail-message-to"
      aria-expanded={open}
      title={open ? t('mailUx.headers.hideDetails') : t('mailUx.headers.details')}
      onClick={onToggle}
    >
      <span className="mail-message-to-names">
        {hidden.length
          ? t('message.toBcc', { names: names(seen) || t('message.nobody'), bcc: names(hidden) })
          : t('message.to', { names: names(seen) || t('message.nobody') })}
      </span>
      {more > 0 && <span className="mail-message-to-more">{t('mailUx.headers.more', { count: more })}</span>}
      {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
    </button>
  )
}

/** Every address, by header, wrapping; each offers what can be done with it */
export function MessageDetails({
  accountId,
  m,
  body,
  onOpenSender
}: {
  accountId: string
  m: MailSummary
  body?: MailBody
  onOpenSender: (a: MailAddress, el: Element) => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const menu = useMenuState<{ a: MailAddress; el: Element }>()
  const { to, cc, bcc } = recipientsOf(m, body)
  const replyTo = replyToShown(body?.replyTo ?? [], m.from)

  const chip = (a: MailAddress, i: number): ReactNode => (
    <button
      key={`${a.email}-${i}`}
      className="mail-address"
      title={formatAddress(a)}
      aria-label={t('mailUx.address.actions', { address: formatAddress(a) })}
      aria-haspopup="menu"
      onClick={(e) => menu.open(anchorFrom(e.currentTarget), { a, el: e.currentTarget })}
    >
      <span className="mail-address-name">{a.name || a.email}</span>
      {a.name && <span className="mail-address-email">{a.email}</span>}
    </button>
  )
  const row = (label: string, list: MailAddress[]): ReactNode =>
    list.length > 0 && (
      <div className="mail-headers-row">
        <dt>{label}</dt>
        <dd>{list.map(chip)}</dd>
      </div>
    )

  const known = (email: string): boolean =>
    contactsOf(accountId).contacts.some((c) =>
      c.emails.some((e) => e.value.toLowerCase() === email.toLowerCase())
    )
  const chosen = menu.state?.data.a
  const chipEl = menu.state?.data.el

  return (
    <>
      <div className="mail-headers">
        <dl>
          {row(t('compose.from'), distinctAddresses(m.from))}
          {row(t('mailUx.headers.replyTo'), replyTo)}
          {row(t('compose.to'), to)}
          {row(t('compose.cc'), cc)}
          {row(t('compose.bcc'), bcc)}
          <div className="mail-headers-row">
            <dt>{t('mailUx.headers.date')}</dt>
            <dd className="mail-headers-date">
              {new Date(m.date).toLocaleString(dateLocale(), { dateStyle: 'full', timeStyle: 'medium' })}
            </dd>
          </div>
        </dl>
        <button className="btn btn-tertiary small" onClick={() => void showHeaders(accountId, m)}>
          <FileText size={14} /> {t('mailUx.headers.showAll')}
        </button>
      </div>
      {menu.state && chosen && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          <MenuTitle>
            <span className="mail-address-menu-title">
              {chosen.name && <strong>{chosen.name}</strong>}
              <span>{chosen.email}</span>
            </span>
          </MenuTitle>
          <MenuItem
            icon={<Copy size={18} />}
            label={t('mailUx.address.copy')}
            onClick={() => {
              menu.close()
              void copyText(chosen.email, t('mailUx.address.copied'))
            }}
          />
          <MenuItem
            icon={<Mail size={18} />}
            label={t('mailUx.address.write')}
            onClick={() => {
              menu.close()
              writeTo(accountId, [chosen])
            }}
          />
          {featureOn('contacts') && !known(chosen.email) && (
            <MenuItem
              icon={<UserPlus size={18} />}
              label={t('mailUx.address.addContact')}
              onClick={() => {
                menu.close()
                addSuggestion(accountId, { address: chosen.email, name: chosen.name, count: 0, last: 0 })
                showView(accountId, 'contacts')
              }}
            />
          )}
          <MenuItem
            icon={<UserRound size={18} />}
            label={t('mailUx.address.card')}
            onClick={() => {
              menu.close()
              if (chipEl) onOpenSender(chosen, chipEl)
            }}
          />
        </Menu>
      )}
    </>
  )
}
