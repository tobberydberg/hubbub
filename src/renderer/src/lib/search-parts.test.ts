import { describe, expect, it } from 'vitest'
import type { UnifiedSearchEntry } from '@shared/talk-types'
import { searchTarget, searchedParts } from './search-parts'

const entry = (
  resourceUrl: string,
  attributes: UnifiedSearchEntry['attributes'] = {}
): UnifiedSearchEntry => ({
  title: 't',
  subline: '',
  resourceUrl,
  attributes
})

describe('the parts the top search covers', () => {
  it('are all, unless switched off there or in Features', () => {
    expect(searchedParts({}, {})).toEqual([
      'messages',
      'mail',
      'files',
      'calendar',
      'contacts',
      'notes',
      'tasks'
    ])
    expect(searchedParts({ files: false }, { mail: false })).toEqual([
      'messages',
      'calendar',
      'contacts',
      'notes',
      'tasks'
    ])
  })
})

describe('what a result opens', () => {
  it('a message in its conversation', () => {
    expect(
      searchTarget(
        'talk-message',
        entry('http://s/call/abc123#message_7', { conversation: 'abc123', messageId: '7' })
      )
    ).toEqual({ kind: 'message', token: 'abc123', messageId: 7 })
    expect(searchTarget('talk-message', entry('http://s/call/abc123#message_9'))).toEqual({
      kind: 'message',
      token: 'abc123',
      messageId: 9
    })
  })

  it('a file by its path', () => {
    expect(searchTarget('files', entry('http://s/f/3', { fileId: '3', path: '/Docs/a.pdf' }))).toEqual({
      kind: 'file',
      path: '/Docs/a.pdf',
      fileId: '3'
    })
  })

  it('an event by its path in the calendar', () => {
    const href = '/remote.php/dav/calendars/alice/personal/hub-qa-next.ics'
    expect(searchTarget('calendar', entry(`http://s/apps/calendar/edit/${btoa(href)}`))).toEqual({
      kind: 'event',
      href
    })
    expect(searchTarget('calendar', entry('http://s/apps/calendar/edit/bm9wZQ=='))).toEqual({ kind: 'link' })
  })

  it('a contact, a note and a mail', () => {
    expect(searchTarget('contacts', entry('http://s/apps/contacts/direct/contact/erik-1~contacts'))).toEqual({
      kind: 'contact',
      uid: 'erik-1',
      book: 'contacts'
    })
    expect(searchTarget('notes', entry('http://s/index.php/apps/notes/note/857'))).toEqual({
      kind: 'note',
      id: 857
    })
    const id = btoa('<20261203.abc@127.0.0.1>').replace(/=+$/, '')
    expect(searchTarget('mail', entry(`http://s/apps/mail/open/${id}`))).toEqual({
      kind: 'mail',
      messageId: '<20261203.abc@127.0.0.1>'
    })
  })

  it('a task in its list', () => {
    expect(searchTarget('tasks', entry('http://s/apps/tasks/#/calendars/personal/tasks/abc.ics'))).toEqual({
      kind: 'task',
      list: 'personal',
      uri: 'abc.ics'
    })
  })

  it('a link when it can’t tell', () => {
    expect(searchTarget('appstore', entry('http://s/settings/apps'))).toEqual({ kind: 'link' })
  })
})
