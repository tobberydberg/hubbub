import type { MailLink } from '@renderer/store/mail'
import { t } from '@renderer/i18n'
import { linkPassword } from '@renderer/lib/mail-links'
import { usePrefs } from '@renderer/store/prefs'
import { sourceOf } from './mail-invitations'

// Large files in mail: rather than attached (and turned away by mail servers, or filling mailboxes),
// uploaded to "Mail attachments" in your Nextcloud files and sent as a public link that ends after a while,
// with a password when you want one. The text gets the file's name, size and until when it can be fetched.

export const LINK_FOLDER = '/Mail attachments'
const MB = 1024 * 1024
/** Attachments grow by about a third on their way (base64), so a server's SIZE takes files that much smaller */
const ENCODED = 1.37

const sizeLimits = new Map<string, Promise<number | null>>()

/** From how big a file is offered as a link: the setting, or what the server for sending takes if less */
export async function linkLimit(accountId: string): Promise<number> {
  const mine = usePrefs.getState().mailLinkLimitMb * MB
  if (sourceOf(accountId) !== 'imap') return mine
  let asked = sizeLimits.get(accountId)
  if (!asked) {
    asked = window.hubbub.mail.smtpSize(accountId).catch(() => null)
    sizeLimits.set(accountId, asked)
  }
  const server = await asked
  return server ? Math.min(mine, Math.floor(server / ENCODED)) : mine
}

const day = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface ShareAnswer {
  url?: string
  expiration?: string | null
}

/**
 * Uploads a file to "Mail attachments" and shares it by a public, view-only link with the settings' end and
 * password. `onProgress` follows the upload; `cancel` (an upload id) can stop it.
 */
export async function uploadAsLink(
  accountId: string,
  file: File,
  uploadId: string,
  onProgress: (sent: number, total: number) => void
): Promise<MailLink> {
  const off = window.hubbub.onUploadProgress((p) => {
    if (p.id === uploadId) onProgress(p.sent, p.total)
  })
  let path: string
  try {
    const res = await window.hubbub.upload({
      accountId,
      remotePath: `${LINK_FOLDER}/${file.name.replace(/[/\\]/g, '_')}`,
      data: await file.arrayBuffer(),
      contentType: file.type || 'application/octet-stream',
      uploadId
    })
    if (!res.ok) throw new Error(res.error || t('notices:mailLinks.uploadFailed', { status: res.status }))
    path = res.path
  } finally {
    off()
  }
  const prefs = usePrefs.getState()
  const expires = prefs.mailLinkDays > 0 ? Date.now() + prefs.mailLinkDays * 86_400_000 : null
  let password = prefs.mailLinkPassword ? linkPassword() : undefined
  const share = async (): Promise<{ ok: boolean; data: ShareAnswer | null; error?: string }> => {
    const res = await window.hubbub.ocs<ShareAnswer>({
      accountId,
      method: 'POST',
      path: '/ocs/v2.php/apps/files_sharing/api/v1/shares',
      body: {
        path,
        shareType: 3,
        permissions: 1,
        ...(expires ? { expireDate: day(expires) } : {}),
        ...(password ? { password } : {})
      }
    })
    return { ok: res.ok, data: res.data, error: res.error }
  }
  let made = await share()
  // The server asks for a password on every link: one is made
  if (!made.ok && !password && /password/i.test(made.error ?? '')) {
    password = linkPassword()
    made = await share()
  }
  if (!made.ok || !made.data?.url)
    throw new Error(
      made.error
        ? t('notices:mailLinks.noLink', { folder: LINK_FOLDER, error: made.error })
        : t('notices:mailLinks.noLinkNoAnswer', { folder: LINK_FOLDER })
    )
  // The server may set an earlier end itself
  const serverEnd = made.data.expiration ? new Date(made.data.expiration.replace(' ', 'T')).getTime() : NaN
  return {
    uid: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    url: made.data.url,
    path,
    expires: Number.isFinite(serverEnd) ? serverEnd : expires,
    ...(password ? { password } : {})
  }
}

export { linkBlock } from '@renderer/lib/mail-links'
