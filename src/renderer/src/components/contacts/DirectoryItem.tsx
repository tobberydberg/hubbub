import { useTranslation } from 'react-i18next'
import { Building2 } from 'lucide-react'
import { updateContacts } from '@renderer/store/contacts'
import { useMicrosoft } from '@renderer/store/microsoft'
import { useOrgName } from '@renderer/sync/ms-directory'

// Contacts' sidebar: a Microsoft account's company directory, "<Organization> directory", next to the
// account's own contacts. No count: a large organization's is never read whole.

export function DirectoryItem({
  accountId,
  ms,
  many,
  active
}: {
  accountId: string
  ms: string
  /** More than one directory shows: an unnamed one says whose it is */
  many: boolean
  active: boolean
}) {
  const { t } = useTranslation('contacts')
  const org = useOrgName(ms)
  const email = useMicrosoft((s) => s.accounts.find((a) => a.id === ms)?.email)
  const name = org
    ? t('msPeople.directoryOf', { org })
    : many && email
      ? t('msPeople.directoryOfAccount', { email })
      : t('msPeople.directory')
  return (
    <button
      className={`cal-item${active ? ' active' : ''}`}
      onClick={() =>
        updateContacts(accountId, (c) => {
          c.filter = { kind: 'directory', ms }
        })
      }
    >
      <Building2 size={16} />
      <span className="cal-item-name">{name}</span>
    </button>
  )
}
