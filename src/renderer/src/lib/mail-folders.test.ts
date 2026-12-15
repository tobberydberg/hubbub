import { describe, expect, it } from 'vitest'
import type { MailFolder } from '@shared/mail'
import {
  childPath,
  countUnreadChange,
  folderRows,
  labelKeyword,
  labelName,
  renamedPath,
  spacedLabel
} from './mail-folders'

const f = (path: string, extra: Partial<MailFolder> = {}): MailFolder => ({
  id: path,
  account: 'a',
  path,
  delimiter: '.',
  unread: 0,
  selectable: true,
  ...extra
})

describe('folderRows', () => {
  it('puts special folders first and subfolders under their folder', () => {
    const rows = folderRows([
      f('Team.Meetings'),
      f('INBOX.Trash', { role: 'trash' }),
      f('Archive', { role: 'archive' }),
      f('Team'),
      f('INBOX', { role: 'inbox' }),
      f('INBOX.Sent', { role: 'sent' }),
      f('Alpha')
    ])
    expect(rows.map((r) => [r.name, r.depth])).toEqual([
      ['Inbox', 0],
      ['Sent', 0],
      ['Trash', 0],
      ['Archive', 0],
      ['Alpha', 0],
      ['Team', 0],
      ['Meetings', 1]
    ])
    expect(rows.find((r) => r.name === 'Team')?.parent).toBe(true)
  })
  it('puts shared mailboxes last, under made-up parents, and never as your Inbox or Sent', () => {
    const s = (path: string, extra: Partial<MailFolder> = {}): MailFolder =>
      f(path, { delimiter: '/', shared: true, ...extra })
    const rows = folderRows([
      s('Shared/sales.team/INBOX', { unread: 50 }),
      s('Shared/sales.team/Sent', { unread: 3 }),
      s('Shared/sales.team/INBOX/Leads', { unread: 6 }),
      s('Shared/ops.team/Archive'),
      s('Shared/ops.team/INBOX'),
      f('INBOX/Projects', { delimiter: '/' }),
      f('Drafts', { delimiter: '/', role: 'drafts' }),
      f('INBOX', { delimiter: '/', role: 'inbox' }),
      f('Sent', { delimiter: '/', role: 'sent' })
    ])
    expect(rows.map((r) => [r.name, r.depth, r.placeholder])).toEqual([
      ['Inbox', 0, false],
      ['Projects', 1, false],
      ['Drafts', 0, false],
      ['Sent', 0, false],
      ['Shared', 0, true],
      ['ops.team', 1, true],
      ['Inbox', 2, false],
      ['Archive', 2, false],
      ['sales.team', 1, true],
      ['Inbox', 2, false],
      ['Leads', 3, false],
      ['Sent', 2, false]
    ])
    const team = rows.find((r) => r.name === 'sales.team')
    expect(team?.folder.selectable).toBe(false)
    expect(team?.folder.shared).toBe(true)
    expect(team?.unreadBelow).toBe(59)
  })

  it('keeps a listed "Shared" that holds only shared folders last', () => {
    const rows = folderRows([
      f('Shared', { delimiter: '/', selectable: false }),
      f('Shared/ops.team/INBOX', { delimiter: '/', shared: true }),
      f('Zeta', { delimiter: '/' })
    ])
    expect(rows.map((r) => r.name)).toEqual(['Zeta', 'Shared', 'ops.team', 'Inbox'])
  })
})

describe('childPath and renamedPath', () => {
  it('makes new folders where the server keeps them', () => {
    const plain = [f('INBOX', { role: 'inbox' }), f('Work')]
    expect(childPath('New', null, plain)).toBe('New')
    expect(childPath('New', plain[1], plain)).toBe('Work.New')
    const under = [f('INBOX', { role: 'inbox' }), f('INBOX.Work')]
    expect(childPath('New', null, under)).toBe('INBOX.New')
    expect(renamedPath(f('Team.Meetings'), 'Calls')).toBe('Team.Calls')
  })
})

describe('labels', () => {
  it('names the shared labels and makes keywords', () => {
    expect(labelName('$label4')).toBe('To do')
    expect(labelKeyword('to do')).toBe('$label4')
    expect(labelKeyword('Big project (2026)')).toBe('Big_project_2026_')
  })
  it('shows "_" in a keyword as spaces when chosen, and makes the same keyword from that name', () => {
    expect(spacedLabel('Project_Y', true)).toBe('Project Y')
    expect(spacedLabel('Project_Y', false)).toBe('Project_Y')
    expect(spacedLabel('Big_project_2026_', true)).toBe('Big project 2026')
    expect(spacedLabel('___', true)).toBe('___')
    expect(labelKeyword(spacedLabel('Project_Y', true))).toBe('Project_Y')
  })
})

describe('countUnreadChange', () => {
  it('counts each message once, in its own folder', () => {
    const folders = { a: [f('INBOX', { unread: 10 }), f('Team', { unread: 2 })] }
    const five = Array.from({ length: 5 }, () => ({ account: 'a', folder: 'INBOX' }))
    countUnreadChange(folders, [...five, { account: 'a', folder: 'Team' }], -1)
    // Not 5 × 5 fewer
    expect(folders.a.map((x) => x.unread)).toEqual([5, 1])
    countUnreadChange(folders, five, 1)
    expect(folders.a[0].unread).toBe(10)
  })
  it('never goes below none, and leaves unknown folders alone', () => {
    const folders = { a: [f('INBOX', { unread: 1 })] }
    countUnreadChange(
      folders,
      [
        { account: 'a', folder: 'INBOX' },
        { account: 'a', folder: 'INBOX' },
        { account: 'b', folder: 'INBOX' },
        { account: 'a', folder: 'Gone' }
      ],
      -1
    )
    expect(folders.a[0].unread).toBe(0)
  })
})
