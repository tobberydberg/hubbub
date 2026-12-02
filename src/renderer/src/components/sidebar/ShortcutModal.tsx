import { useState } from 'react'
import { setApp, useApp, type ModalState } from '@renderer/store/app'
import { onServer, saveShortcut } from '@renderer/sync/shortcuts'
import { Modal } from '../common/Modal'
import { SHORTCUT_ICONS } from './ShortcutIcons'

// A shortcut in the left bar, made or changed: its name, its icon and, for a link, where it goes and
// whether a page of the server opens inside Hubbub or in a window of its own.

const close = (): void => setApp({ modal: null })

export function ShortcutModal({ modal }: { modal: Extract<ModalState, { type: 'shortcut' }> }) {
  const { accountId, isNew } = modal
  const server = useApp((s) => s.accounts[accountId]?.info.serverUrl ?? '')
  const [name, setName] = useState(modal.shortcut.name)
  const [icon, setIcon] = useState(modal.shortcut.icon)
  const link = modal.shortcut.target.kind === 'link' ? modal.shortcut.target : null
  const [url, setUrl] = useState(link?.url ?? '')
  const [inside, setInside] = useState(link?.inside ?? true)
  const validUrl = (() => {
    try {
      return /^https?:$/.test(new URL(url).protocol)
    } catch {
      return false
    }
  })()
  const ours = link && validUrl && onServer(accountId, url)
  const ok = name.trim() && (!link || validUrl)
  const save = (): void => {
    if (!ok) return
    saveShortcut(accountId, {
      ...modal.shortcut,
      name: name.trim(),
      icon,
      target: link ? { kind: 'link', url: url.trim(), inside } : modal.shortcut.target
    })
    close()
  }
  return (
    <Modal
      title={isNew ? 'Add to the left bar' : 'Shortcut'}
      onClose={close}
      footer={
        <>
          <button className="btn btn-tertiary" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!ok} onClick={save}>
            {isNew ? 'Add' : 'Save'}
          </button>
        </>
      }
    >
      <div className="shortcut-form">
        {link && (
          <label className="contact-form-group">
            <span className="contact-form-label">Address</span>
            <input
              className="input"
              autoFocus
              placeholder={`${server.replace(/\/+$/, '')}/apps/deck/`}
              value={url}
              onChange={(e) => setUrl(e.target.value.trim())}
            />
            <span className="shortcut-hint">
              {!url || !validUrl
                ? 'A page of your Nextcloud (Deck, Tables, Forms, …) or any web address'
                : ours
                  ? 'A page of your Nextcloud: it opens signed in'
                  : 'Not on your Nextcloud: it opens in your browser'}
            </span>
          </label>
        )}
        {ours && (
          <label className="share-check">
            <input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} />
            Show it inside Hubbub (else in a window of its own)
          </label>
        )}
        <label className="contact-form-group">
          <span className="contact-form-label">Name</span>
          <input
            className="input"
            autoFocus={!link}
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </label>
        <div className="contact-form-group">
          <span className="contact-form-label">Icon</span>
          <div className="shortcut-icons">
            {Object.entries(SHORTCUT_ICONS).map(([key, { icon: Icon, label }]) => (
              <button
                key={key}
                className={`shortcut-icon${icon === key ? ' on' : ''}`}
                title={label}
                aria-pressed={icon === key}
                onClick={() => setIcon(key)}
              >
                <Icon size={18} strokeWidth={1.75} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
