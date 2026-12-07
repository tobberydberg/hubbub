import { describe, expect, it } from 'vitest'
import { saveTracker } from './save-tracker'

describe('saveTracker', () => {
  it('says a save saved everything when nothing was changed meanwhile', () => {
    const t = saveTracker()
    t.edit()
    const complete = t.begin()
    expect(complete()).toBe(true)
  })
  it('says there is more to save when something was typed during the save', () => {
    const t = saveTracker()
    const complete = t.begin()
    t.edit()
    expect(complete()).toBe(false)
    // The next save has it
    expect(t.begin()()).toBe(true)
  })
})
