import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPreferredSystemLanguages: () => ['en-US'] } }))
vi.mock('./storage', () => ({ readJson: () => ({}) }))

const { NOTE_MAX, TOTAL_MAX, cut, includedVersions, noteText, releaseNotes } = await import('./release-notes')
const { setMainLanguage } = await import('./i18n')

// A release's notes as GitHub's release feed has them: the release body's Markdown rendered, with each
// wrapped line ending in a <br>
const RELEASE = `<p>Hubbub 0.18.0 keeps chatting when the connection goes: messages and files you send offline wait and go by<br>
themselves when you're back.</p>
<h2>What's new</h2>
<h3>Chat</h3>
<ul>
<li><strong>Chat without a connection</strong>:
<ul>
<li>Messages you send offline show in the conversation as<br>
<strong>Waiting to send</strong>.</li>
<li><strong>Edit</strong> puts a waiting message back in the message box.</li>
</ul>
</li>
<li>Suggestions need the delegated permission <code>People.Read</code>; press <kbd>⌘K</kbd> to find it.</li>
</ul>
<h2>Fixed</h2>
<ol>
<li>Plain-text mail in a dark theme follows the theme &amp; the font.</li>
<li>Quotes like &lt;this&gt; &quot;stay&quot; &#8220;as written&#8221;.</li>
</ol>
<p>The full list is in <a href="https://github.com/tobberydberg/hubbub/blob/v0.18.0/CHANGELOG.md">CHANGELOG.md</a>.</p>`

// As GitHub's API renders it, with anchors and icons around the headings
const API_STYLE = `<div class="markdown-heading" dir="auto"><h2 tabindex="-1" class="heading-element" dir="auto">Fixed</h2><a id="user-content-fixed" class="anchor" aria-label="Permalink: Fixed" href="#fixed"><svg class="octicon octicon-link" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m7.775 3.275"></path></svg></a></div>
<ul dir="auto">
<li><g-emoji class="g-emoji" alias="tada">🎉</g-emoji> Calls ring at once.</li>
<li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled checked> Done</li>
</ul>
<pre><code>npm run build
npm run e2e</code></pre>`

const HOSTILE = `<p onclick="steal()">Hello <script>alert('x')</script><b onmouseover="steal()">there</b></p>
<img src="x" onerror="alert(1)" alt="IMAGE ALT">
<a href="javascript:alert(2)">Click me</a>
<iframe src="https://evil.example"><p>FRAME TEXT</p></iframe>
<style>body { display: none }</style>
<svg onload="alert(3)"><title>SVG TITLE</title><script>alert(4)</script></svg>
<noscript>NOSCRIPT</noscript><template><p>TEMPLATE</p></template>
<form action="https://evil.example"><input value="INPUT"><button>BUTTON</button><textarea>TEXTAREA</textarea></form>
<object data="x.swf">OBJECT</object>
<p>&lt;script&gt;alert(5)&lt;/script&gt; and &lt;img src=x onerror=alert(6)&gt;</p>
<p>Null\u0000 and bell\u0007 characters</p>`

describe('noteText', () => {
  it('turns GitHub release notes into plain text: headings on their own line, bullets, links as text', () => {
    expect(noteText(RELEASE)).toBe(
      [
        "Hubbub 0.18.0 keeps chatting when the connection goes: messages and files you send offline wait and go by themselves when you're back.",
        '',
        "What's new",
        '',
        'Chat',
        '• Chat without a connection:',
        '  • Messages you send offline show in the conversation as Waiting to send.',
        '  • Edit puts a waiting message back in the message box.',
        '• Suggestions need the delegated permission People.Read; press ⌘K to find it.',
        '',
        'Fixed',
        ' 1. Plain-text mail in a dark theme follows the theme & the font.',
        ' 2. Quotes like <this> "stay" “as written”.',
        '',
        'The full list is in CHANGELOG.md.'
      ].join('\n')
    )
  })

  it("reads GitHub's API rendering too, keeping code blocks' lines", () => {
    expect(noteText(API_STYLE)).toBe(
      ['Fixed', '• 🎉 Calls ring at once.', '• Done', '', 'npm run build', 'npm run e2e'].join('\n')
    )
  })

  it('keeps only the text of anything hostile, as inert text', () => {
    const text = noteText(HOSTILE)
    expect(text).toBe(
      [
        'Hello there',
        '',
        'Click me',
        '',
        '<script>alert(5)</script> and <img src=x onerror=alert(6)>',
        '',
        'Null and bell characters'
      ].join('\n')
    )
    for (const gone of [
      'alert(1)',
      'alert(2)',
      'alert(3)',
      'alert(4)',
      'steal',
      'javascript:',
      'evil.example'
    ]) {
      expect(text).not.toContain(gone)
    }
    for (const gone of [
      'IMAGE ALT',
      'FRAME',
      'SVG TITLE',
      'NOSCRIPT',
      'TEMPLATE',
      'INPUT',
      'BUTTON',
      'TEXTAREA'
    ]) {
      expect(text).not.toContain(gone)
    }
  })

  it('is empty for an empty note', () => {
    expect(noteText('')).toBe('')
    expect(noteText('<p> </p>\n\n<ul></ul>')).toBe('')
  })
})

describe('cut', () => {
  it('leaves short text as it is', () => {
    expect(cut('short', 10)).toBe('short')
  })
  it('cuts at the end of a line, or of a word, with "…"', () => {
    expect(cut('first line here\nsecond line here', 20)).toBe('first line here …')
    expect(cut('one two three four five six', 16)).toBe('one two three …')
    expect(cut('x'.repeat(30), 10)).toBe(`${'x'.repeat(10)} …`)
  })
})

const note = (version: string, html = `<p>News in ${version}</p>`): { version: string; note: string } => ({
  version,
  note: html
})

describe('releaseNotes', () => {
  it('lists each version after the one running, up to the one offered, newest first', () => {
    const raw = [note('0.16.0'), note('0.18.1'), note('0.15.0'), note('0.17.0'), note('0.18.0')]
    expect(releaseNotes(raw, '0.14.0', '0.18.1')).toEqual([
      { version: '0.18.1', text: 'News in 0.18.1' },
      { version: '0.18.0', text: 'News in 0.18.0' },
      { version: '0.17.0', text: 'News in 0.17.0' },
      { version: '0.16.0', text: 'News in 0.16.0' },
      { version: '0.15.0', text: 'News in 0.15.0' }
    ])
  })

  it('leaves out older and newer versions, prereleases, odd tags, repeats and broken entries', () => {
    const raw = [
      note('0.19.0'),
      note('0.18.1'),
      note('0.18.1'),
      note('0.18.0-beta.2'),
      note('v0.18.0'),
      note('website-2026'),
      note('0.14.0'),
      note('0.13.1'),
      null,
      { version: 18 },
      { version: '0.16.0', note: null }
    ]
    expect(releaseNotes(raw, '0.14.0', '0.18.1')).toEqual([
      { version: '0.18.1', text: 'News in 0.18.1' },
      { version: '0.18.0', text: 'News in v0.18.0' },
      { version: '0.16.0', text: '' }
    ])
  })

  it('keeps prereleases for someone running one', () => {
    const raw = [note('1.0.0'), note('1.0.0-rc.2'), note('1.0.0-rc.10'), note('1.0.0-rc.1')]
    expect(releaseNotes(raw, '1.0.0-rc.1', '1.0.0').map((n) => n.version)).toEqual([
      '1.0.0',
      '1.0.0-rc.10',
      '1.0.0-rc.2'
    ])
  })

  it("takes a single note as the offered version's", () => {
    expect(releaseNotes('<p>Just this</p>', '0.18.0', '0.18.1')).toEqual([
      { version: '0.18.1', text: 'Just this' }
    ])
  })

  it('is empty without notes, or with versions it cannot read', () => {
    expect(releaseNotes(null, '0.14.0', '0.18.1')).toEqual([])
    expect(releaseNotes(undefined, '0.14.0', '0.18.1')).toEqual([])
    expect(releaseNotes([note('0.15.0')], 'dev', '0.18.1')).toEqual([])
  })

  it('cuts a long note, and stops at a total, saying the rest is on the release page', () => {
    const long = (v: string): { version: string; note: string } =>
      note(v, Array.from({ length: 400 }, (_, i) => `<p>Line ${i} of the news in ${v}.</p>`).join('\n'))
    const notes = releaseNotes(
      ['0.20.0', '0.19.0', '0.18.0', '0.17.0', '0.16.0', '0.15.0'].map(long),
      '0.14.0',
      '0.20.0'
    )
    expect(notes).toHaveLength(6)
    expect(notes[0].text.length).toBeLessThanOrEqual(NOTE_MAX + 2)
    expect(notes[0].text.endsWith(' …')).toBe(true)
    expect(notes[0].more).toBe(true)
    const total = notes.reduce((sum, n) => sum + n.text.length, 0)
    expect(total).toBeLessThanOrEqual(TOTAL_MAX + 2 * notes.length)
    expect(notes.at(-1)).toEqual({ version: '0.15.0', text: '', more: true })
  })
})

describe('includedVersions', () => {
  const offer = {
    version: '0.18.1',
    from: '0.14.0',
    notes: ['0.18.1', '0.18.0', '0.17.0', '0.16.0', '0.15.0'].map((version) => ({ version, text: '' }))
  }

  it('names the versions an update brings besides the one it takes you to, oldest first', () => {
    setMainLanguage('en')
    expect(includedVersions(offer)).toBe(
      'You have 0.14.0. This update takes you to 0.18.1, which includes 0.15.0, 0.16.0, 0.17.0 and 0.18.0.'
    )
    setMainLanguage('sv')
    expect(includedVersions(offer)).toBe(
      'Du har 0.14.0. Uppdateringen tar dig till 0.18.1, som också innehåller 0.15.0, 0.16.0, 0.17.0 och 0.18.0.'
    )
    setMainLanguage('en')
  })

  it('says nothing for an update of a single version', () => {
    expect(includedVersions({ ...offer, from: '0.18.0', notes: [{ version: '0.18.1', text: '' }] })).toBe('')
    expect(includedVersions({ ...offer, notes: [] })).toBe('')
  })
})
