import { t } from '@renderer/i18n'
import type { DragEvent } from 'react'

// Dragging things between Hubbub's parts: a mail, a file in Nextcloud, a chat message or a person, each as
// its own kind of data, so a drop target can tell while dragging over it whether it takes the thing (the data
// itself can only be read on the drop). Spring-loaded buttons open their part while something is held over
// them.

export type DragItem =
  | {
      kind: 'mail'
      accountId: string
      subject: string
      from: { name?: string; email: string }
      date: number
      /** The mail as the list knows it, to find it again */
      key: string
      messageId?: string
    }
  | {
      kind: 'file'
      accountId: string
      path: string
      name: string
      mime?: string
      size?: number
      fileId?: number
    }
  | {
      kind: 'message'
      accountId: string
      token: string
      id: number
      author: string
      text: string
      timestamp: number
      room?: string
    }
  | { kind: 'person'; accountId: string; name: string; email?: string; userId?: string }

export type DragKind = DragItem['kind']

const TYPE = (kind: DragKind): string => `application/x-hubbub-item-${kind}`

/** Starts dragging an item (with plain text for other apps) */
export function startDrag(e: DragEvent, item: DragItem): void {
  e.dataTransfer.setData(TYPE(item.kind), JSON.stringify(item))
  e.dataTransfer.setData('text/plain', textOf(item))
  e.dataTransfer.effectAllowed = 'copyMove'
}

const textOf = (item: DragItem): string =>
  item.kind === 'mail'
    ? item.subject
    : item.kind === 'file'
      ? item.name
      : item.kind === 'message'
        ? item.text
        : item.email
          ? `${item.name} <${item.email}>`
          : item.name

/** Which of Hubbub's kinds a drag carries */
export function draggedKinds(types: readonly string[]): DragKind[] {
  return (['mail', 'file', 'message', 'person'] as const).filter((k) => types.includes(TYPE(k)))
}

/** The item dropped, of one of these kinds; null for anything else */
export function droppedItem(e: DragEvent, kinds: readonly DragKind[]): DragItem | null {
  for (const k of kinds) {
    const raw = e.dataTransfer.getData(TYPE(k))
    if (!raw) continue
    try {
      const item = JSON.parse(raw) as DragItem
      if (item && item.kind === k) return item
    } catch {
      // Not ours after all
    }
  }
  return null
}

/** A short line for what's being added from a dragged item (a task's title, a note's first line) */
export function titleOf(item: DragItem): string {
  const cut = (s: string): string => (s.length > 80 ? `${s.slice(0, 77)}…` : s)
  switch (item.kind) {
    case 'mail':
      return `Mail: ${item.subject || '(no subject)'}`
    case 'file':
      return item.name
    case 'message':
      return cut(item.text.split('\n').find((l) => l.trim()) ?? t('notices:libDrag.message'))
    case 'person':
      return t('notices:libDrag.getBackTo', { name: item.name })
  }
}
