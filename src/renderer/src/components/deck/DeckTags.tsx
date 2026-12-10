import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Trash2 } from 'lucide-react'
import { LABEL_COLORS, nextLabelColor, type DeckBoard, type DeckLabel } from '@renderer/lib/deck'
import { createTag, deleteTag, openBoardDialog, updateTag } from '@renderer/sync/deck-board'
import { ColorPicker } from '../common/ColorPicker'
import { Popover, anchorFrom, type Anchor } from '../common/Menu'
import { Modal } from '../common/Modal'

// A board's tags: rename one (saved when you leave its name), give it another colour, delete it (it comes
// off every card), or make a new one. For those who may manage the board; opened from the board's menu or
// from a card's tags.

const PALETTE = LABEL_COLORS.map((c) => `#${c.toLowerCase()}`)

export function DeckTags({ accountId, board }: { accountId: string; board: DeckBoard }) {
  const { t } = useTranslation(['deck', 'common'])
  const close = (): void => openBoardDialog(accountId, null)
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => nextLabelColor(board.labels))
  const [coloring, setColoring] = useState<{ anchor: Anchor; label: DeckLabel | null } | null>(null)
  const add = async (): Promise<void> => {
    if (!name.trim()) return
    if (await createTag(accountId, board.id, name, color)) {
      setName('')
      setColor(nextLabelColor([...board.labels, { id: 0, title: name, color }]))
    }
  }
  return (
    <Modal
      title={t('deck2.tags.title', { title: board.title })}
      onClose={close}
      footer={
        <button className="btn btn-primary" onClick={close}>
          {t('common:actions.done')}
        </button>
      }
    >
      <p className="modal-text">{t('deck2.tags.intro')}</p>
      <div className="deck2-tags" role="list" aria-label={t('deck2.tags.listLabel')}>
        {board.labels.map((l) => (
          <TagRow
            key={l.id}
            label={l}
            onColor={(anchor) => setColoring({ anchor, label: l })}
            onRename={(title) => void updateTag(accountId, board.id, l, { title })}
            onDelete={() => deleteTag(accountId, board.id, l)}
          />
        ))}
        {!board.labels.length && <p className="help">{t('deck2.tags.none')}</p>}
      </div>
      <div className="deck2-tag-new">
        <button
          className="deck2-tag-swatch"
          style={{ background: `#${color}` }}
          title={t('deck2.tags.newColor')}
          aria-label={t('deck2.tags.newColor')}
          onClick={(e) => setColoring({ anchor: anchorFrom(e.currentTarget), label: null })}
        />
        <input
          className="input"
          value={name}
          placeholder={t('deck2.tags.newName')}
          aria-label={t('deck2.tags.newName')}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void add()
          }}
        />
        <button className="btn btn-secondary small" disabled={!name.trim()} onClick={() => void add()}>
          <Plus size={14} /> {t('deck2.tags.add')}
        </button>
      </div>
      {coloring && (
        <Popover
          anchor={coloring.anchor}
          onClose={() => setColoring(null)}
          className="popover cal-color-menu"
        >
          <div className="smart-picker-title">
            {coloring.label
              ? t('deck2.tags.colorOf', { name: coloring.label.title })
              : t('deck2.tags.newColor')}
          </div>
          <ColorPicker
            colors={PALETTE}
            value={`#${(coloring.label?.color ?? color).toLowerCase()}`}
            onChange={(c) => {
              const hex = c.replace(/^#/, '').toUpperCase()
              const label = coloring.label
              setColoring(null)
              if (label) void updateTag(accountId, board.id, label, { color: hex })
              else setColor(hex)
            }}
          />
        </Popover>
      )}
    </Modal>
  )
}

function TagRow({
  label,
  onColor,
  onRename,
  onDelete
}: {
  label: DeckLabel
  onColor: (anchor: Anchor) => void
  onRename: (title: string) => void
  onDelete: () => void
}) {
  const { t } = useTranslation('deck')
  const [title, setTitle] = useState(label.title)
  // The name as changed elsewhere, or put back when the change was refused
  useEffect(() => setTitle(label.title), [label.title])
  // What the field has as it's left (a change typed just before isn't in `title` yet)
  const save = (value: string): void => {
    if (!value.trim()) setTitle(label.title)
    else if (value.trim() !== label.title) onRename(value)
  }
  return (
    <div className="deck2-tag" role="listitem">
      <button
        className="deck2-tag-swatch"
        style={{ background: `#${label.color}` }}
        title={t('deck2.tags.colorOf', { name: label.title })}
        aria-label={t('deck2.tags.colorOf', { name: label.title })}
        onClick={(e) => onColor(anchorFrom(e.currentTarget))}
      />
      <input
        className="input"
        value={title}
        aria-label={t('deck2.tags.nameOf', { name: label.title })}
        maxLength={100}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={(e) => save(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape' && title !== label.title) {
            e.stopPropagation()
            setTitle(label.title)
          }
        }}
      />
      <span className="deck2-tag-preview-slot" aria-hidden>
        <span
          className="deck-label deck2-tag-preview"
          style={{ ['--label-color' as string]: `#${label.color}` }}
        >
          {label.title}
        </span>
      </span>
      <button
        className="icon-btn small"
        title={t('deck2.tags.deleteName', { name: label.title })}
        onClick={onDelete}
      >
        <Trash2 size={15} />
      </button>
    </div>
  )
}
