import { describe, expect, it } from 'vitest'
import type { Activity } from '@renderer/api/talk'
import { activityParts, mergeActivities } from './activity'

const file = { type: 'file', id: '266', name: 'Notes.md', link: 'https://cloud/f/266' }
const user = { type: 'user', id: 'bob', name: 'Bob' }

describe('activity', () => {
  it('splits the subject into text and parameters', () => {
    expect(
      activityParts({
        subject: 'You shared Notes.md with Bob',
        subject_rich: ['You shared {file} with {user}', { file, user }]
      })
    ).toEqual([{ text: 'You shared ' }, { param: file }, { text: ' with ' }, { param: user }])
    // Without parameters (an empty list, as PHP sends it) or rich text, the plain subject
    expect(activityParts({ subject: 'Hello', subject_rich: ['Hello', []] })).toEqual([{ text: 'Hello' }])
    expect(activityParts({ subject: 'Plain' })).toEqual([{ text: 'Plain' }])
    // An unknown placeholder stays as it is
    expect(activityParts({ subject: 'x', subject_rich: ['{file} and {other}', { file }] })).toEqual([
      { param: file },
      { text: ' and {other}' }
    ])
  })

  it('merges a fresh page with what is shown', () => {
    const a = (id: number): Activity => ({ activity_id: id }) as Activity
    expect(mergeActivities([a(5), a(4)], [a(4), a(3), a(1)]).map((x) => x.activity_id)).toEqual([5, 4, 3, 1])
  })
})
