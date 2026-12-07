import { SharePermission as P, ShareType } from '@renderer/api/nextcloud'
import { t } from '@renderer/i18n'

// What a share allows, in the words Nextcloud Files uses: view only, can edit, or (a folder's link or
// email share) file drop, where people can only add files. Anything else Nextcloud allows is "custom".

export type Access = 'view' | 'edit' | 'drop' | 'custom'

const EDIT_FILE = P.Read | P.Update
const EDIT_FOLDER = P.Read | P.Update | P.Create | P.Delete

/** Shares by link or email: no resharing, and file drop for folders */
export const isLinkLike = (shareType: number): boolean =>
  shareType === ShareType.Link || shareType === ShareType.Email

export function accessOf(permissions: number, folder: boolean): Access {
  const p = permissions & ~P.Share
  if (p === P.Read) return 'view'
  if (p === P.Create && folder) return 'drop'
  if (p === (folder ? EDIT_FOLDER : EDIT_FILE)) return 'edit'
  return 'custom'
}

/** The permissions for an access, keeping resharing as it was (where a share can have it) */
export function permissionsFor(access: Exclude<Access, 'custom'>, folder: boolean, reshare: boolean): number {
  const base = access === 'view' ? P.Read : access === 'drop' ? P.Create : folder ? EDIT_FOLDER : EDIT_FILE
  return reshare && access !== 'drop' ? base | P.Share : base
}

export const mayReshare = (permissions: number): boolean => (permissions & P.Share) !== 0

/** The accesses a share can have */
export function accessChoices(
  shareType: number,
  folder: boolean
): { value: Exclude<Access, 'custom'>; label: string }[] {
  return [
    { value: 'view', label: t('files:access.view') },
    { value: 'edit', label: t('files:access.edit') },
    ...(folder && isLinkLike(shareType) ? [{ value: 'drop' as const, label: t('files:access.drop') }] : [])
  ]
}

export function shareKind(shareType: number): string {
  switch (shareType) {
    case ShareType.User:
      return t('files:shareKind.person')
    case ShareType.Group:
      return t('files:shareKind.group')
    case ShareType.Link:
      return t('files:shareKind.link')
    case ShareType.Email:
      return t('files:shareKind.email')
    case ShareType.Federated:
      return t('files:shareKind.federated')
    case ShareType.Team:
      return t('files:shareKind.team')
    case ShareType.Conversation:
      return t('files:shareKind.conversation')
    default:
      return t('files:shareKind.share')
  }
}

/** A share's expiry from Nextcloud ("2026-12-24 00:00:00") as YYYY-MM-DD for a date field */
export const expiryDate = (expiration: string | null | undefined): string => (expiration ?? '').slice(0, 10)
