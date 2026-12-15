// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { frameDoc } from './MailFrame'

describe('the frame a message is drawn in', () => {
  it('declares the dark scheme for plain text in a dark theme, so it isn’t drawn on a white page', () => {
    expect(frameDoc('Hello', true, null, 'adapted', true)).toContain(':root{color-scheme:dark}')
  })

  it('declares the light scheme for plain text in a light theme', () => {
    expect(frameDoc('Hello', true, null, 'sent', false)).toContain(':root{color-scheme:light}')
  })

  it('keeps mail shown on white on a light page, whatever the theme', () => {
    const doc = frameDoc('<p>Hello</p>', false, null, 'sent', true)
    expect(doc).toContain(':root{color-scheme:light}')
    expect(doc).toContain('background:#fff')
  })
})
