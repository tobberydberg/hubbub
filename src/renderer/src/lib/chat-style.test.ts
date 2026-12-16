import { describe, expect, it } from 'vitest'
import { actionsLeft, chatStyleClass } from './chat-style'

describe('chatStyleClass', () => {
  it('adds nothing for the usual look', () => {
    expect(chatStyleClass('standard', false, 'accent')).toBe('')
  })
  it('names the layout and the boxes with their colours', () => {
    expect(chatStyleClass('teams', false, 'accent')).toBe('chat-teams')
    expect(chatStyleClass('teams', true, 'purple')).toBe('chat-teams chat-bubbles bubble-purple')
    expect(chatStyleClass('standard', true, 'contrast')).toBe('chat-bubbles bubble-contrast')
  })
})

describe('actionsLeft', () => {
  it('puts the actions at the right end of a wide message', () => {
    expect(actionsLeft(500, 200, 120)).toBe(300)
  })
  it('keeps them clear of the name on a short message, reaching past its end', () => {
    expect(actionsLeft(160, 200, 120)).toBe(128)
    // A long name and a short line: after the name
    expect(actionsLeft(300, 200, 260)).toBe(268)
  })
  it('never starts left of a message without a name (one following another)', () => {
    expect(actionsLeft(60, 200, 0)).toBe(0)
    expect(actionsLeft(400, 200, 0)).toBe(200)
  })
})
