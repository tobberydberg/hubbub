import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, session: {}, BrowserWindow: class {} }))
vi.mock('./storage', () => ({ readJson: vi.fn(), writeJson: vi.fn() }))
const { deviceIdMap, hasDeviceIds, isItemList, migrationPlan } = await import('./origin-migration')

const id = (c: string): string => c.repeat(64)
const mic = (deviceId: string, label: string) => ({ kind: 'audioinput', label, deviceId })

describe('deviceIdMap', () => {
  it('maps the old ids to the new ones of the same device, by kind and name', () => {
    const map = deviceIdMap(
      [mic(id('a'), 'Headset'), { kind: 'videoinput', label: 'Camera', deviceId: id('b') }],
      [mic(id('c'), 'Headset'), { kind: 'videoinput', label: 'Camera', deviceId: id('d') }]
    )
    expect([...map]).toEqual([
      [id('a'), id('c')],
      [id('b'), id('d')]
    ])
  })
  it('leaves out what isn’t certain: no name, a name twice, another kind, a device gone', () => {
    expect(deviceIdMap([mic(id('a'), '')], [mic(id('c'), '')]).size).toBe(0)
    expect(deviceIdMap([mic(id('a'), 'USB')], [mic(id('c'), 'USB'), mic(id('d'), 'USB')]).size).toBe(0)
    expect(deviceIdMap([mic(id('a'), 'USB'), mic(id('b'), 'USB')], [mic(id('c'), 'USB')]).size).toBe(0)
    expect(
      deviceIdMap([mic(id('a'), 'USB')], [{ kind: 'audiooutput', label: 'USB', deviceId: id('c') }]).size
    ).toBe(0)
    expect(deviceIdMap([mic(id('a'), 'USB')], []).size).toBe(0)
    expect(deviceIdMap([mic('default', 'Default')], [mic('default', 'Default')]).size).toBe(0)
  })
})

describe('migrationPlan', () => {
  it('copies every item as it is, translating remembered device ids', () => {
    const prefs = JSON.stringify({
      state: { microphoneId: id('a'), cameraId: null, theme: 'onyx' },
      version: 2
    })
    const items: [string, string][] = [
      ['hubbub-prefs', prefs],
      ['hubbub-drafts', '{"x":"åäö 🎉"}'],
      ['empty', '']
    ]
    const plan = migrationPlan(items, new Map([[id('a'), id('c')]]))
    expect(JSON.parse(plan[0][1]).state).toEqual({ microphoneId: id('c'), cameraId: null, theme: 'onyx' })
    expect(plan.slice(1)).toEqual(items.slice(1))
    expect(migrationPlan(items, new Map())).toBe(items)
  })
  it('changes only whole ids, not text that contains one', () => {
    const plan = migrationPlan([['k', `{"a":"${id('a')}","b":"x${id('a')}"}`]], new Map([[id('a'), id('c')]]))
    expect(plan[0][1]).toBe(`{"a":"${id('c')}","b":"x${id('a')}"}`)
  })
})

describe('isItemList and hasDeviceIds', () => {
  it('takes only pairs of strings', () => {
    expect(isItemList([['a', 'b']])).toBe(true)
    expect(isItemList([])).toBe(true)
    expect(isItemList([['a', 1]])).toBe(false)
    expect(isItemList([['a']])).toBe(false)
    expect(isItemList({})).toBe(false)
    expect(isItemList(null)).toBe(false)
  })
  it('tells when a device was chosen', () => {
    expect(hasDeviceIds([['hubbub-prefs', `{"microphoneId":"${id('f')}"}`]])).toBe(true)
    expect(hasDeviceIds([['hubbub-prefs', '{"microphoneId":null}']])).toBe(false)
  })
})
