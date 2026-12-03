import { describe, expect, it } from 'vitest'
import type { DragEvent } from 'react'
import { draggedKinds, droppedItem, startDrag, titleOf, type DragItem } from './drag'

const fakeEvent = (): DragEvent => {
  const data = new Map<string, string>()
  return {
    dataTransfer: {
      setData: (t: string, v: string) => void data.set(t, v),
      getData: (t: string) => data.get(t) ?? '',
      get types() {
        return [...data.keys()]
      },
      effectAllowed: 'none'
    }
  } as unknown as DragEvent
}

describe('dragging between parts', () => {
  const mail: DragItem = {
    kind: 'mail',
    accountId: 'a',
    subject: 'Budget',
    from: { email: 'anna@example.test', name: 'Anna' },
    date: 0,
    key: 'k'
  }

  it('carries the item as its own kind, with text for other apps', () => {
    const e = fakeEvent()
    startDrag(e, mail)
    expect(draggedKinds(e.dataTransfer.types)).toEqual(['mail'])
    expect(e.dataTransfer.getData('text/plain')).toBe('Budget')
    expect(droppedItem(e, ['mail'])).toEqual(mail)
    expect(droppedItem(e, ['file', 'person'])).toBeNull()
  })

  it('names what is added from it', () => {
    expect(titleOf(mail)).toBe('Mail: Budget')
    expect(
      titleOf({
        kind: 'message',
        accountId: 'a',
        token: 't',
        id: 1,
        author: 'B',
        text: '\nHello there\nmore',
        timestamp: 0
      })
    ).toBe('Hello there')
    expect(titleOf({ kind: 'person', accountId: 'a', name: 'Carol' })).toBe('Get back to Carol')
  })
})
