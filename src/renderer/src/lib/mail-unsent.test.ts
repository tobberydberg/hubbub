import { describe, expect, it } from 'vitest'
import { onRestart, readNotes, withNote, withoutNote, type UnsentNote } from './mail-unsent'

const note = (id: string, state: UnsentNote['state'] = 'waiting'): UnsentNote => ({
  accountId: 'a',
  id,
  state
})

describe('notes of messages on their way out', () => {
  it('are read back as kept, without anything unreadable', () => {
    expect(readNotes(JSON.stringify([note('1'), { id: 2 }, null, note('3', 'handed')]))).toEqual([
      note('1'),
      note('3', 'handed')
    ])
    expect(readNotes(null)).toEqual([])
    expect(readNotes('not json')).toEqual([])
    expect(readNotes('{"a":1}')).toEqual([])
  })
  it('follow a message from Send to the server', () => {
    let notes = withNote([], note('1'))
    notes = withNote(notes, note('2'))
    notes = withNote(notes, note('1', 'handed'))
    expect(notes).toEqual([note('2'), note('1', 'handed')])
    expect(withoutNote(notes, '1')).toEqual([note('2')])
  })
})

describe('onRestart', () => {
  it('sends what was waiting, asks about what was being handed over, shows what had come back', () => {
    expect(onRestart('waiting')).toBe('send')
    expect(onRestart('handed')).toBe('ask')
    expect(onRestart('returned')).toBe('write')
  })
})
