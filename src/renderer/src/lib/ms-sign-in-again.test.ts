import { describe, expect, it } from 'vitest'
import type { MsAccountInfo } from '@shared/microsoft'
import { signInAgainAsks } from './ms-sign-in-again'

const account = (id: string, more: Partial<MsAccountInfo> = {}): MsAccountInfo => ({
  id,
  email: `${id}@example.test`,
  name: 'Alice Test',
  tenant: 'common',
  clientId: 'client',
  mode: 'integrated',
  serverId: 'acc',
  parts: { mail: true, calendar: true, contacts: true },
  color: '#2d72c4',
  ...more
})

describe('signInAgainAsks', () => {
  const old = account('old', { lacksLater: true })
  it('asks an account signed in before the mailbox settings were asked for, shown in this Mail', () => {
    expect(signInAgainAsks([old, account('new')], ['old', 'new'], [])).toEqual([old])
    expect(signInAgainAsks([old], ['other'], [])).toEqual([])
  })
  it('doesn’t ask again once answered Not now', () => {
    expect(signInAgainAsks([old], ['old'], ['old'])).toEqual([])
  })
  it('leaves an account signed out to its own notice', () => {
    expect(signInAgainAsks([{ ...old, needsSignIn: true }], ['old'], [])).toEqual([])
  })
})
