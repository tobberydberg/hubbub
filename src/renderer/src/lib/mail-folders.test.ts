import { describe, expect, it } from 'vitest'
import type { MailFolder } from '@shared/mail'
import { childPath, folderRows, labelKeyword, labelName, renamedPath } from './mail-folders'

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
      ['Archive', 0],
      ['Trash', 0],
      ['Alpha', 0],
      ['Team', 0],
      ['Meetings', 1]
    ])
    expect(rows.find((r) => r.name === 'Team')?.parent).toBe(true)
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
})
