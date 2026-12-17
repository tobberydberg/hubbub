// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@renderer/i18n'
import type { MailFolder, MailSummary } from '@shared/mail'
import { useMail, type MailAccountState } from '@renderer/store/mail'
import { FolderPicker, LabelPicker, MessageMenu, SnoozePicker } from './MailMenus'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const folder = (id: string, role?: MailFolder['role']): MailFolder => ({
  id,
  account: 'a1',
  path: id,
  delimiter: '.',
  role,
  unread: 0,
  selectable: true
})
const message: MailSummary = {
  id: '1',
  folder: 'INBOX',
  account: 'a1',
  subject: 'Design review',
  from: [{ name: 'Bob Test', email: 'bob@example.com' }],
  to: [{ name: 'Alice Test', email: 'alice@example.com' }],
  cc: [],
  date: Date.UTC(2026, 11, 17, 9),
  seen: true,
  flagged: false,
  answered: false,
  forwarded: false,
  draft: false,
  hasAttachments: false,
  labels: []
}

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  useMail.setState((s) => {
    s.accounts.acc = {
      backend: 'imap',
      accounts: null,
      folders: { a1: [folder('INBOX', 'inbox'), folder('Projects'), folder('Archive', 'archive')] },
      place: null,
      query: '',
      list: null,
      selected: [],
      open: null,
      scheduled: null,
      snoozed: {},
      collapsed: []
    } as MailAccountState
  })
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const item = (text: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('.menu-item')].find(
    (e) => e.querySelector(':scope > span:not(.menu-hint):not(.mail-picker-tick)')?.textContent === text
  )!

describe('Mail’s right-click menu', () => {
  it('has Labels, Snooze, Move to and (under More) Copy to as submenus beside it', () => {
    const onClose = vi.fn()
    act(() =>
      root.render(h(MessageMenu, { accountId: 'acc', anchor: { x: 0, y: 0 }, messages: [message], onClose }))
    )
    for (const name of ['Labels', 'Snooze', 'Move to', 'More']) {
      expect(item(name).getAttribute('aria-haspopup')).toBe('menu')
      expect(item(name).getAttribute('aria-expanded')).toBe('false')
    }
    // Move to: the folders to filter, without the one it's in; the menu stays
    act(() => item('Move to').click())
    const panel = document.querySelector('.menu-sub-panel')!
    expect(panel.getAttribute('aria-label')).toBe('Move to')
    expect(panel.classList.contains('mail-picker')).toBe(true)
    expect(document.activeElement?.matches('input.mail-picker-filter')).toBe(true)
    expect([...panel.querySelectorAll('.menu-item')].map((e) => e.textContent)).toEqual([
      'Archive',
      'Projects'
    ])
    expect(item('Reply')).toBeTruthy()
    // Labels: tick boxes and Manage labels
    act(() => item('Labels').click())
    expect(document.querySelectorAll('.menu-sub-panel')).toHaveLength(1)
    const labels = document.querySelector('.menu-sub-panel')!
    expect(labels.querySelectorAll('[role=menuitemcheckbox]').length).toBeGreaterThan(0)
    expect(item('Manage labels…')).toBeTruthy()
    // Snooze: the times and a date to pick
    act(() => item('Snooze').click())
    expect(document.querySelector('.menu-sub-panel')?.textContent).toContain('Choose a time…')
    // Copy to, a submenu in More
    act(() => item('More').click())
    act(() => item('Copy to').click())
    const copy = document.querySelectorAll('.menu-sub-panel')[1]
    expect(copy.getAttribute('aria-label')).toBe('Copy to')
    expect([...copy.querySelectorAll('.menu-item')].map((e) => e.textContent)).toEqual([
      'Inbox',
      'Archive',
      'Projects'
    ])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps the list toolbar’s pickers as popovers of their own', () => {
    const onClose = vi.fn()
    const onPick = vi.fn()
    const anchor = { x: 0, y: 0 }
    act(() =>
      root.render(
        h(FolderPicker, {
          accountId: 'acc',
          account: 'a1',
          anchor,
          title: 'Move to',
          exclude: 'INBOX',
          onPick,
          onClose
        })
      )
    )
    expect(document.querySelector('.mail-picker .menu-title')?.textContent).toBe('Move to')
    expect(document.activeElement?.matches('input.mail-picker-filter')).toBe(true)
    act(() => item('Projects').click())
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'Projects' }))
    expect(onClose).toHaveBeenCalled()
    act(() => root.render(h(LabelPicker, { accountId: 'acc', anchor, messages: [message], onClose })))
    expect(document.querySelector('.mail-picker .menu-title')?.textContent).toBe('Labels')
    expect(item('Manage labels…')).toBeTruthy()
    act(() => root.render(h(SnoozePicker, { anchor, onPick, onClose })))
    expect(item('Choose a time…')).toBeTruthy()
  })
})
