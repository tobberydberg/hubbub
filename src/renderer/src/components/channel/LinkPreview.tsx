import { useTranslation } from 'react-i18next'
import { CalendarClock } from 'lucide-react'
import { media } from '@shared/ipc'
import { bookingTokenIn, formatFreeTimes } from '@renderer/lib/booking-pages'
import { referenceImageId, siteOf } from '@renderer/lib/links'
import { useApp } from '@renderer/store/app'
import { useBookingPage } from '@renderer/sync/booking-pages'
import { openInNextcloud } from '@renderer/sync/files'
import { useLinkReference } from '@renderer/sync/references'

// Under a message: the first link's page, with its site, title, description and image, as Nextcloud
// previews it (like Mattermost's link previews).

export function LinkPreview({ accountId, link }: { accountId: string; link: string }) {
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const booking = bookingTokenIn(link, serverUrl)
  // Nextcloud previews a booking page only as "Nextcloud"
  if (booking) return <BookingCard accountId={accountId} token={booking} link={link} />
  return <PagePreview accountId={accountId} link={link} serverUrl={serverUrl} />
}

function PagePreview({ accountId, link, serverUrl }: { accountId: string; link: string; serverUrl: string }) {
  const ref = useLinkReference(accountId, link)
  const og = ref?.openGraphObject
  if (!og?.name || ref?.accessible === false) return null
  const href = og.link || link
  const imageId = referenceImageId(og.thumb, serverUrl)
  const open = (e: React.MouseEvent): void => {
    e.preventDefault()
    void window.hubbub.app.openExternal(href)
  }
  return (
    <div className="link-preview">
      <div className="link-preview-text">
        <span className="link-preview-site">{siteOf(href)}</span>
        <a className="link-preview-title" href={href} title={href} onClick={open}>
          {og.name}
        </a>
        {og.description && <p className="link-preview-description">{og.description}</p>}
      </div>
      {imageId && (
        <a className="link-preview-image" href={href} onClick={open} tabIndex={-1} aria-hidden>
          <img src={media.referencePreview(accountId, imageId)} alt="" loading="lazy" />
        </a>
      )}
    </div>
  )
}

/** A Nextcloud Calendar booking page: whose, how long, and the next free times */
function BookingCard({ accountId, token, link }: { accountId: string; token: string; link: string }) {
  const { t } = useTranslation('chat')
  const data = useBookingPage(accountId, token)
  if (!data) return null
  const { page, free } = data
  const open = (e: React.MouseEvent): void => {
    e.preventDefault()
    openInNextcloud(accountId, link)
  }
  return (
    <div className="link-preview booking-card">
      <div className="link-preview-text">
        <span className="link-preview-site">
          <CalendarClock size={12} /> {t('booking.page')}
          {page.owner ? ` · ${page.owner.name}` : ''}
        </span>
        <a className="link-preview-title" href={link} title={link} onClick={open}>
          {page.name}
        </a>
        {page.description && <p className="link-preview-description">{page.description}</p>}
        <p className="booking-card-free">
          {t('booking.minutes', { minutes: page.minutes })} ·{' '}
          {free.length ? t('booking.nextFree', { times: formatFreeTimes(free) }) : t('booking.noFreeTimes')}
        </p>
        <button className="btn btn-tertiary small booking-card-book" onClick={open}>
          {t('booking.bookATime')}
        </button>
      </div>
    </div>
  )
}
