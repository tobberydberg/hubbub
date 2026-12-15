import { useEffect } from 'react'
import { ExternalLink, Folder, NotebookPen, Plus, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '@renderer/store/app'
import { useNotes, updateNotes, type NotesFilter } from '@renderer/store/notes'
import { loadNotes, newNote } from '@renderer/sync/notes'
import { CallWidget } from '../calls/CallWidget'
import { PartSettingsButton } from '../common/PartSettings'
import { SidebarHead } from '../sidebar/SidebarHead'

// Notes' sidebar: a new note, and which notes to show: all, favorites, or a category.

const same = (a: NotesFilter, b: NotesFilter): boolean => JSON.stringify(a) === JSON.stringify(b)

export function NotesSidebar({ accountId }: { accountId: string }) {
  const { t } = useTranslation(['notes', 'common'])
  const label = useApp((s) => s.accounts[accountId]?.info.label)
  const serverUrl = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const state = useNotes((s) => s.accounts[accountId])
  const loaded = !!state?.notes

  useEffect(() => {
    if (!loaded) void loadNotes(accountId)
  }, [accountId, loaded])

  const notes = state?.notes ?? []
  const filter = state?.filter ?? { kind: 'all' }
  const categories = [...new Set(notes.map((n) => n.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  )
  const count = (f: NotesFilter): number =>
    notes.filter((n) =>
      f.kind === 'all' ? true : f.kind === 'favorites' ? n.favorite : n.category === f.name
    ).length
  const item = (f: NotesFilter, icon: React.ReactNode, name: string) => (
    <button
      key={JSON.stringify(f)}
      className={`cal-item${same(filter, f) ? ' active' : ''}`}
      onClick={() =>
        updateNotes(accountId, (n) => {
          n.filter = f
        })
      }
    >
      {icon}
      <span className="cal-item-name">{name}</span>
      {loaded && <span className="cal-item-count">{count(f)}</span>}
    </button>
  )

  return (
    <aside className="sidebar">
      <SidebarHead title={<span className="sidebar-header-title static">{label}</span>}>
        <PartSettingsButton part="notes" />
      </SidebarHead>
      <div className="sidebar-scroll cal-side ws-side">
        <button className="cal-new" onClick={() => void newNote(accountId)}>
          <Plus size={16} /> {t('sidebar.newNote')}
        </button>
        <div className="cal-section">
          <div className="cal-section-title">{t('common:apps.notes')}</div>
          {item({ kind: 'all' }, <NotebookPen size={16} />, t('sidebar.all'))}
          {item({ kind: 'favorites' }, <Star size={16} />, t('sidebar.favorites'))}
        </div>
        {categories.length > 0 && (
          <div className="cal-section">
            <div className="cal-section-title">{t('sidebar.categories')}</div>
            {categories.map((c) => item({ kind: 'category', name: c }, <Folder size={16} />, c))}
          </div>
        )}
        {state?.error && <p className="cal-side-note error">{state.error}</p>}
        <button
          className="cal-side-link"
          onClick={() =>
            void window.hubbub.app.openNextcloud(accountId, `${serverUrl.replace(/\/+$/, '')}/apps/notes/`)
          }
        >
          <ExternalLink size={13} /> {t('sidebar.openInNextcloud')}
        </button>
      </div>
      <CallWidget />
    </aside>
  )
}
