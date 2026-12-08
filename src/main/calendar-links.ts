// The links Nextcloud gives for a published calendar, as the calendar file to read. Nextcloud Calendar's
// "Copy public link" opens a web page (…/apps/calendar/p/TOKEN), and the calendar's own address
// (…/remote.php/dav/public-calendars/TOKEN) is a WebDAV folder: both are its .ics only with ?export,
// which is what "Copy subscription link" gives.

/** A published Nextcloud calendar's link as the link to its .ics; any other link as it is */
export function nextcloudFeedUrl(url: URL): URL {
  const page = /^(.*?)\/(?:index\.php\/)?apps\/calendar\/(?:p|embed)\/([A-Za-z0-9]+)(?:[-/].*)?$/.exec(
    url.pathname
  )
  if (page) {
    const feed = new URL(url.href)
    feed.pathname = `${page[1]}/remote.php/dav/public-calendars/${page[2]}`
    feed.search = '?export'
    feed.hash = ''
    return feed
  }
  const dav = /\/remote\.php\/dav\/public-calendars\/[A-Za-z0-9]+\/?$/.test(url.pathname)
  if (dav && !url.searchParams.has('export')) {
    const feed = new URL(url.href)
    feed.search = '?export'
    feed.hash = ''
    return feed
  }
  return url
}
