import { describe, expect, it } from 'vitest'
import { chatStyleClass } from './chat-style'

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
