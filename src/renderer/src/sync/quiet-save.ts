import { scheduledByClient } from '@renderer/lib/invitations'

// Saving an event in the user's calendar without Nextcloud mailing anyone about it (see saveQuietly in
// mail-invitations.ts for why it takes two saves).

/**
 * Saves an event with its organizer marked as scheduling it (SCHEDULE-AGENT=CLIENT), so Nextcloud sends
 * nothing, then once more without the mark, unless the user organizes it. Resolves with what the
 * calendar answered the first save.
 */
export async function putQuietly(
  accountId: string,
  href: string,
  ics: string,
  etag: string | null,
  /** The user organizes the meeting */
  mine: boolean
): Promise<{ status: number; body: string }> {
  // The invitees are marked only in a meeting you organize (see scheduledByClient)
  const res = await window.hubbub.calendarObject(accountId, {
    method: 'PUT',
    href,
    body: scheduledByClient(ics, true, mine),
    etag
  })
  if (res.status < 200 || res.status >= 300) return res
  // A meeting you organize keeps the mark: taking it off would make Nextcloud invite everyone.
  // Editing it in Hubbub takes it off, and then the invitees get your change as they should.
  if (mine) return res
  const now = await window.hubbub.calendarObject(accountId, { method: 'GET', href })
  if (now.status === 200) {
    // Left marked if this fails: answering in Hubbub takes the mark off
    await window.hubbub.calendarObject(accountId, {
      method: 'PUT',
      href,
      body: scheduledByClient(now.body, false),
      etag: now.etag
    })
  }
  return res
}
