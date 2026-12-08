// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18next from 'i18next'
import '@renderer/i18n'
import { BETA_DOCS_URL, BetaBadge } from './BetaBadge'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const openExternal = vi.fn(async () => undefined)
Object.assign(window, { hubbub: { app: { openExternal } } })

afterEach(async () => {
  document.body.innerHTML = ''
  await i18next.changeLanguage('en')
})

function render(): { badge: HTMLButtonElement; parent: ReturnType<typeof vi.fn> } {
  const parent = vi.fn()
  const host = document.body.appendChild(document.createElement('div'))
  act(() => createRoot(host).render(h('h3', { onClick: parent }, 'Offline', h(BetaBadge))))
  return { badge: host.querySelector<HTMLButtonElement>('.beta-badge')!, parent }
}

describe('the Beta badge', () => {
  it('says what Beta means, to the eye and to a screen reader', () => {
    const { badge } = render()
    expect(badge.textContent).toBe('Beta')
    expect(badge.type).toBe('button')
    expect(badge.title).toMatch(/^Beta in Hubbub 1\.0: .*rough edges/)
    expect(badge.getAttribute('aria-label')).toBe(`Beta: ${badge.title}`)
  })

  it('speaks Swedish too', async () => {
    await act(() => i18next.changeLanguage('sv'))
    const { badge } = render()
    expect(badge.title).toMatch(/^Beta i Hubbub 1\.0: det fungerar/)
  })

  it('opens the docs’ list of what’s Beta, and not what it sits in', () => {
    const { badge, parent } = render()
    act(() => badge.click())
    expect(openExternal).toHaveBeenCalledWith(BETA_DOCS_URL)
    expect(parent).not.toHaveBeenCalled()
  })

  it('points at a heading the docs have, which lists the parts that carry it', () => {
    // A Windows checkout without .gitattributes would have CRLF line ends
    const page = readFileSync(resolve(process.cwd(), 'docs/limits.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(BETA_DOCS_URL).toMatch(/\/limits\/#beta-in-hubbub-10$/)
    expect(page).toContain('\n## Beta in Hubbub 1.0\n')
    const listed = page.split('## Beta in Hubbub 1.0')[1].split('\n## ')[0]
    for (const part of [
      'Microsoft 365',
      'Working offline',
      'shared notes editor',
      'S/MIME keys kept on the Nextcloud server',
      'Assistant',
      'whiteboard on a call',
      'Beta** badge'
    ])
      expect(listed).toContain(part)
  })
})
