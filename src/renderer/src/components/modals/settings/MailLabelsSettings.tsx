import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { Plus } from 'lucide-react'
import { isAddedMail, type MailAccountInfo } from '@shared/mail'
import { isMsMail } from '@renderer/api/mail-graph'
import { mailAccountLabel } from '@renderer/lib/mail-accounts'
import type { LabelRow } from '@renderer/lib/mail-labels'
import { useApp } from '@renderer/store/app'
import { useMailLabels } from '@renderer/store/mail-labels'
import { useMicrosoft } from '@renderer/store/microsoft'
import { usePrefs } from '@renderer/store/prefs'
import { useMailAccountNames } from '@renderer/sync/mail-accounts'
import { sourceOf } from '@renderer/sync/mail-invitations'
import { onceHere } from '@renderer/sync/mail-added'
import {
  countLabel,
  createLabel,
  deleteLabel,
  deleteQuestion,
  loadLabels,
  renameLabel,
  setLabelColor,
  useLabelRows,
  useServerMailAccounts
} from '@renderer/sync/mail-labels'
import { LabelColorPicker } from '../../mail/LabelColorPicker'
import { LabelDot } from '../../mail/LabelChips'
import { MsSignInAgainLine } from '../../mail/MsSignInAgain'
import { Popover, type Anchor, anchorFrom } from '../../common/Menu'
import { Toggle } from '../../common/Modal'
import { Row } from './ui'

// Settings → Mail → Labels: every label of your mail accounts, one row per name (a label with the same
// name on several accounts is one label here), with its colour, accounts and how many messages have it;
// rename, recolour, delete (asked first, saying how many messages lose it) and make new ones. And whether
// "_" in a mail server's label names shows as spaces.

export function MailLabels() {
  const { t } = useTranslation('settings')
  const order = useApp((s) => s.accountOrder)
  const servers = useApp((s) => s.accounts)
  const spaces = usePrefs((s) => s.mailLabelSpaces)
  return (
    <>
      <Row title={t('mailLabels.spaces.title')} sub={t('mailLabels.spaces.sub')}>
        <Toggle on={spaces} onChange={(v) => usePrefs.getState().set({ mailLabelSpaces: v })} />
      </Row>
      {order.map((id) => (
        <ServerLabels
          key={id}
          accountId={id}
          server={order.length > 1 ? servers[id]?.info.label : undefined}
        />
      ))}
      <p className="imap-note">{t('mailLabels.oneLabel')}</p>
    </>
  )
}

function ServerLabels({ accountId, server }: { accountId: string; server?: string }) {
  const { t } = useTranslation(['settings', 'common'])
  const all = useServerMailAccounts(accountId)
  // An added mail account shown with more servers is listed with the first
  const accounts = useMemo(() => all?.filter((a) => onceHere(accountId, a.id)), [all, accountId])
  const rows = useLabelRows(accountId, undefined, accounts)
  const sets = useMailLabels((s) => s.sets[accountId])
  const progress = useMailLabels((s) => s.progress)
  const names = useMailAccountNames(accountId)
  // Their colours are only kept here (a mail server without METADATA): said under the list
  const local = usePrefs((s) => Object.keys(s.mailLabelColors[accountId] ?? {}).length > 0)
  const [adding, setAdding] = useState(false)
  // Signed in before Hubbub asked for Outlook's colours: a line with Sign in again; else the note
  const msLacking = useMicrosoft(
    useShallow((s) => s.accounts.filter((a) => a.lacksLater).map((a) => `ms:${a.id}`))
  )
  useEffect(() => {
    if (accounts?.length) void loadLabels(accountId, true, accounts)
  }, [accountId, accounts])
  if (!accounts?.length) return null
  const nameOf = (id: string): string =>
    mailAccountLabel(
      names,
      accounts.find((a) => a.id === id),
      id
    )
  const kinds = new Set(accounts.map((a) => kindOf(accountId, a)))
  // Nextcloud Mail can't count them (a Microsoft account without the permission says so below)
  const notCounted = accounts.some(
    (a) => kindOf(accountId, a) === 'nextcloud' && sets?.[a.id] && !sets[a.id].counted
  )
  const noColors = accounts.filter((a) => sets?.[a.id]?.colors === 'none' && !msLacking.includes(a.id))
  const msHere = accounts.filter((a) => isMsMail(a.id)).map((a) => a.id.slice('ms:'.length))
  const keptHere = accounts.some((a) => sets?.[a.id]?.colors === 'local') || local
  return (
    <div className="mail-labels-server">
      {server && <div className="mail-labels-server-name">{server}</div>}
      {progress && (
        <p className="mail-labels-progress" role="status">
          {progress.total
            ? t('mailLabels.progress', { done: progress.done, total: progress.total })
            : t('mailLabels.working')}
        </p>
      )}
      {!rows.length && <p className="imap-note">{t('mailLabels.none')}</p>}
      <div className="mail-labels-list">
        {rows.map((row) => (
          <LabelLine
            key={row.key}
            accountId={accountId}
            row={row}
            accounts={row.entries.map((e) => nameOf(e.account)).filter((n, i, all) => all.indexOf(n) === i)}
            busy={!!progress}
          />
        ))}
      </div>
      {adding ? (
        <NameField
          placeholder={t('mailLabels.newName')}
          confirm={t('mailLabels.create')}
          onCancel={() => setAdding(false)}
          onSave={async (name) => {
            if (await createLabel(accountId, name)) setAdding(false)
          }}
        />
      ) : (
        <button className="btn btn-primary mail-labels-new" onClick={() => setAdding(true)}>
          <Plus size={15} /> {t('mailLabels.new')}
        </button>
      )}
      {notCounted && <p className="imap-note">{t('mailLabels.noCounts')}</p>}
      {keptHere && kinds.has('imap') && <p className="imap-note">{t('mailLabels.keptHere')}</p>}
      <MsSignInAgainLine ms={msHere} why="colors" />
      {noColors.length > 0 && (
        <p className="imap-note">
          {t('mailLabels.msNoColors', { accounts: noColors.map((a) => nameOf(a.id)).join(', ') })}
        </p>
      )}
    </div>
  )
}

/** (an added mail account is a mail server of its own) */
const kindOf = (accountId: string, a: MailAccountInfo): 'graph' | 'nextcloud' | 'imap' =>
  isMsMail(a.id) ? 'graph' : isAddedMail(a.id) ? 'imap' : sourceOf(accountId)

/** A label's row: its colour (click to change), name, accounts and count; rename and delete in place */
function LabelLine({
  accountId,
  row,
  accounts,
  busy
}: {
  accountId: string
  row: LabelRow
  accounts: string[]
  busy: boolean
}) {
  const { t } = useTranslation(['settings', 'common'])
  const [mode, setMode] = useState<'show' | 'rename' | 'delete'>('show')
  const [colors, setColors] = useState<Anchor | null>(null)
  const [count, setCount] = useState<number | null | undefined>(undefined)
  const askDelete = (): void => {
    setMode('delete')
    setCount(undefined)
    void countLabel(accountId, row).then(setCount)
  }
  if (mode === 'rename')
    return (
      <div className="mail-labels-row">
        <LabelDot color={row.color} size={14} />
        <NameField
          initial={row.name}
          placeholder={t('mailLabels.newName')}
          confirm={t('mailLabels.rename')}
          onCancel={() => setMode('show')}
          onSave={async (name) => {
            setMode('show')
            await renameLabel(accountId, row, name)
          }}
        />
      </div>
    )
  return (
    <div className={`mail-labels-row${mode === 'delete' ? ' asking' : ''}`}>
      <button
        className="mail-labels-color"
        title={t('mailLabels.color')}
        aria-label={t('mailLabels.colorOf', { name: row.name })}
        onClick={(e) => setColors(anchorFrom(e.currentTarget))}
      >
        <LabelDot color={row.color} size={14} />
      </button>
      <span className="mail-labels-name">{row.name}</span>
      <span className="mail-labels-accounts" title={accounts.join(' · ')}>
        {accounts.join(' · ')}
      </span>
      <span className="mail-labels-count">
        {row.count !== undefined ? t('mailLabels.count', { count: row.count }) : ''}
      </span>
      <button className="btn-link" disabled={busy || mode === 'delete'} onClick={() => setMode('rename')}>
        {t('mailLabels.rename')}
      </button>
      <button className="btn-link danger" disabled={busy || mode === 'delete'} onClick={askDelete}>
        {t('mailLabels.delete')}
      </button>
      {mode === 'delete' && (
        <div className="mail-labels-confirm" role="alert">
          <span>{count === undefined ? t('mailLabels.counting') : deleteQuestion(row, count)}</span>
          <button className="btn btn-tertiary" onClick={() => setMode('show')}>
            {t('common:actions.cancel')}
          </button>
          <button
            className="btn btn-danger"
            disabled={count === undefined || busy}
            onClick={() => {
              setMode('show')
              void deleteLabel(accountId, row)
            }}
          >
            {t('mailLabels.delete')}
          </button>
        </div>
      )}
      {colors && (
        <Popover
          anchor={colors}
          onClose={() => setColors(null)}
          className="popover label-colors-popover"
          role="dialog"
        >
          <LabelColorPicker
            value={row.color}
            onPick={(color) => {
              setColors(null)
              void setLabelColor(accountId, row, color)
            }}
          />
        </Popover>
      )}
    </div>
  )
}

/** A name to type: Enter saves, Esc puts it back */
function NameField({
  initial = '',
  placeholder,
  confirm,
  onSave,
  onCancel
}: {
  initial?: string
  placeholder: string
  confirm: string
  onSave: (name: string) => void | Promise<void>
  onCancel: () => void
}) {
  const { t } = useTranslation('common')
  const [value, setValue] = useState(initial)
  const save = (): void => {
    if (value.trim()) void onSave(value.trim())
  }
  return (
    <div className="mail-labels-field">
      <input
        className="input"
        autoFocus
        value={value}
        maxLength={80}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') {
            e.stopPropagation()
            onCancel()
          }
        }}
      />
      <button className="btn btn-tertiary" onClick={onCancel}>
        {t('actions.cancel')}
      </button>
      <button className="btn btn-primary" disabled={!value.trim()} onClick={save}>
        {confirm}
      </button>
    </div>
  )
}
