import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, MailOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import type { LabelRow } from '@renderer/lib/mail-labels'
import { useMail } from '@renderer/store/mail'
import { useMailLabels } from '@renderer/store/mail-labels'
import {
  askDeleteLabel,
  askNewLabel,
  askRenameLabel,
  labelQuery,
  loadLabels,
  loadQuotas,
  markLabelRead,
  setLabelColor,
  showLabel,
  useLabelRows
} from '@renderer/sync/mail-labels'
import { Menu, MenuItem, MenuSeparator, MenuTitle, useMenuState } from '../common/Menu'
import { LabelDot } from './LabelChips'
import { LabelColorPicker } from './LabelColorPicker'

// Mail's sidebar: the labels of your mail accounts, each in its colour with how many messages have it
// (where the server says cheaply); click one for its mail in the folder shown, right-click to rename,
// recolour, mark its mail read or delete it; + makes a new one.

export function SidebarLabels({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail')
  const accounts = useMail((s) => s.accounts[accountId]?.accounts)
  const messages = useMail((s) => s.accounts[accountId]?.list?.messages)
  const query = useMail((s) => s.accounts[accountId]?.query)
  const progress = useMailLabels((s) => s.progress)
  const rows = useLabelRows(accountId, messages)
  const menu = useMenuState<LabelRow>()
  useEffect(() => {
    if (!accounts?.length) return
    void loadLabels(accountId)
    void loadQuotas(accountId)
  }, [accountId, accounts])
  if (!accounts?.length) return null
  const row = menu.state?.data
  return (
    <div className="cal-section mail-side-labels">
      <div className="cal-section-title mail-labels-title">
        <span>{t('sidebar.labels')}</span>
        <button
          className="icon-btn mail-labels-add"
          title={t('labelUx.new')}
          aria-label={t('labelUx.new')}
          onClick={() => askNewLabel(accountId)}
        >
          <Plus size={14} />
        </button>
      </div>
      {progress && (
        <p className="cal-side-note" role="status">
          {progress.total
            ? t('labelUx.progress', { done: progress.done, total: progress.total })
            : t('labelUx.working')}
        </p>
      )}
      {rows.map((r) => {
        const active = r.entries.some((e) => query === labelQuery(e.keyword))
        return (
          <button
            key={r.key}
            className={`cal-item${active ? ' active' : ''}`}
            title={t('sidebar.labelTitle')}
            onClick={() => showLabel(accountId, r)}
            onContextMenu={(e) => {
              e.preventDefault()
              menu.open({ x: e.clientX, y: e.clientY }, r)
            }}
          >
            <span className="mail-side-label-dot">
              <LabelDot color={r.color} />
            </span>
            <span className="cal-item-name">{r.name}</span>
            {!!r.count && <span className="mail-unread">{r.count}</span>}
          </button>
        )
      })}
      {menu.state && row && (
        <Menu anchor={menu.state.anchor} onClose={menu.close}>
          <MenuItem
            icon={<Eye size={18} />}
            label={t('labelUx.show')}
            onClick={() => {
              menu.close()
              showLabel(accountId, row)
            }}
          />
          <MenuItem
            icon={<Pencil size={18} />}
            label={t('labelUx.rename')}
            onClick={() => {
              menu.close()
              askRenameLabel(accountId, row)
            }}
          />
          <MenuTitle>{t('labelUx.color')}</MenuTitle>
          <div className="menu-colors">
            <LabelColorPicker
              value={row.color}
              onPick={(color) => {
                menu.close()
                void setLabelColor(accountId, row, color)
              }}
            />
          </div>
          <MenuItem
            icon={<MailOpen size={18} />}
            label={t('labelUx.markRead')}
            onClick={() => {
              menu.close()
              void markLabelRead(accountId, row)
            }}
          />
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 size={18} />}
            danger
            label={t('labelUx.delete')}
            onClick={() => {
              menu.close()
              void askDeleteLabel(accountId, row)
            }}
          />
        </Menu>
      )}
    </div>
  )
}
