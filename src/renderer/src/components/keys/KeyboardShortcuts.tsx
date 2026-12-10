import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { create } from 'zustand'
import {
  SHORTCUT_AREAS,
  areaName,
  shortcutDescription,
  shortcutWhen,
  keyGlyphs,
  keysOn,
  matches,
  searchShortcuts,
  shortcut,
  type Platform,
  type Shortcut,
  type ShortcutArea
} from '@renderer/lib/keyboard-shortcuts'
import { ErrorBoundary } from '../common/ErrorBoundary'
import { Modal } from '../common/Modal'

// Keyboard shortcuts: every key in Hubbub, grouped by where it works and searchable, from the one list in
// lib/keyboard-shortcuts.ts. Opened with ⌘/ (Ctrl+/), Help → Keyboard Shortcuts, or ? in Calendar, Tasks and
// Notes (which then shows that part first).

const platform: Platform = window.hubbub.platform === 'darwin' ? 'mac' : 'other'

const useOverlay = create<{ open: boolean; area: ShortcutArea | null }>(() => ({ open: false, area: null }))

/** Shows the keyboard shortcuts, the area given first */
export const openShortcuts = (area: ShortcutArea | null = null): void =>
  useOverlay.setState({ open: true, area })

const closeShortcuts = (): void => useOverlay.setState({ open: false, area: null })

/** One way to press a shortcut: the keys, one after the other for a sequence */
function Keys({ s }: { s: Shortcut }) {
  const { t } = useTranslation('shortcuts')
  const ways = keysOn(s, platform)
  const combo = (c: string, i: number) => (
    <span key={i} className="kbs-combo">
      {keyGlyphs(c, platform).map((g, j) => (
        <kbd key={j}>{g}</kbd>
      ))}
    </span>
  )
  return (
    <span className="kbs-keys">
      {ways.map((c, i) => (
        <span key={i} className="kbs-way">
          {i > 0 && <span className="kbs-sep">{s.sequence ? t('overlay.then') : t('overlay.or')}</span>}
          {combo(c, i)}
        </span>
      ))}
    </span>
  )
}

/** Mounted once in the window: listens for its key and the menu, and shows the overlay when asked */
export function KeyboardShortcuts() {
  const { t } = useTranslation('shortcuts')
  const open = useOverlay((s) => s.open)
  useEffect(() => {
    const off = window.hubbub.app.onMenuCommand((cmd) => {
      if (cmd.type === 'keyboard-shortcuts') openShortcuts()
    })
    // The menu has the key too; this is for keyboards whose / the menu doesn't see (it takes Shift there)
    const onKey = (e: KeyboardEvent): void => {
      if (!matches(e, shortcut('general.shortcuts'), platform)) return
      e.preventDefault()
      openShortcuts()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  return open ? (
    <ErrorBoundary part="Keyboard shortcuts" label={t('overlay.title')} quiet onError={closeShortcuts}>
      <Overlay />
    </ErrorBoundary>
  ) : null
}

function Overlay() {
  const { t } = useTranslation('shortcuts')
  const first = useOverlay((s) => s.area)
  const [query, setQuery] = useState('')
  // Worked out on every render (a hundred or so shortcuts): a new language renders again, and the search
  // then matches the new words
  const found = searchShortcuts(query, platform)
  const areas = first
    ? [...SHORTCUT_AREAS].sort((a, b) => +(b.id === first) - +(a.id === first))
    : SHORTCUT_AREAS
  const groups = areas
    .map((a) => ({ ...a, items: found.filter((s) => s.area === a.id) }))
    .filter((g) => g.items.length)

  return (
    <Modal title={t('overlay.title')} size="large" onClose={closeShortcuts}>
      <div className="kbs">
        <label className="kbs-search">
          <Search size={14} />
          <input
            autoFocus
            placeholder={t('overlay.search')}
            aria-label={t('overlay.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Esc clears the search first, then closes
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                e.nativeEvent.stopImmediatePropagation()
                setQuery('')
              }
            }}
          />
        </label>
        <div className="kbs-list">
          {!groups.length && <p className="kbs-none">{t('overlay.noMatch', { query })}</p>}
          {groups.map((g) => (
            <section key={g.id} className="kbs-group">
              <h3>{areaName(g.id)}</h3>
              {g.items.map((s) => (
                <div key={s.id} className="kbs-row">
                  <span className="kbs-what">
                    {shortcutDescription(s)}
                    {s.when && <span className="kbs-when">{shortcutWhen(s)}</span>}
                  </span>
                  <Keys s={s} />
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </Modal>
  )
}
