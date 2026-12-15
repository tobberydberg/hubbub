import { describe, expect, it } from 'vitest'
import { draggedSidebarWidth, railWidth, shownSidebarWidth } from './sidebar-width'

describe('the sidebar’s width', () => {
  it('shows the width chosen where the window has room', () => {
    expect(shownSidebarWidth(400, 1400, 65)).toBe(400)
  })
  it('gives way in a narrow window, leaving the content 480 px, and comes back as it grows', () => {
    expect(shownSidebarWidth(400, 900, 65)).toBe(355)
    expect(shownSidebarWidth(400, 850, 0)).toBe(370)
    expect(shownSidebarWidth(400, 1000, 65)).toBe(400)
  })
  it('is never narrower than its least', () => {
    expect(shownSidebarWidth(400, 600, 65)).toBe(232)
  })
  it('takes a dragged width between the least and the most, leaving the content its room', () => {
    expect(draggedSidebarWidth(600, 1600, 65)).toBe(480)
    expect(draggedSidebarWidth(100, 1600, 65)).toBe(232)
    expect(draggedSidebarWidth(400, 900, 65)).toBe(355)
  })
  it('knows the left bar’s width in the bar style', () => {
    expect(railWidth(false, false)).toBe(65)
    expect(railWidth(true, false)).toBe(76)
    expect(railWidth(true, true)).toBe(84)
  })
})
