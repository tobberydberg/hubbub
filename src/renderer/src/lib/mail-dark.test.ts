// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  backgroundBehind,
  contrast,
  fixContrast,
  fixedTextColor,
  hasOwnDesign,
  parseColor,
  readableColor,
  readableRules,
  themedMail,
  withoutDarkRules
} from './mail-dark'

// Onyx
const ONYX = { text: '#e3e4e8', background: '#191b1f', link: '#1592e0' }
const BG = parseColor(ONYX.background)!

const doc = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')

describe('parseColor', () => {
  it('reads hex, rgb(a) and the common names', () => {
    expect(parseColor('#000')).toEqual([0, 0, 0])
    expect(parseColor('#1F3864')).toEqual([31, 56, 100])
    expect(parseColor('#1f386480')).toEqual([31, 56, 100])
    expect(parseColor('rgb(192, 0, 0)')).toEqual([192, 0, 0])
    expect(parseColor('rgba(10,20,30,0.5)')).toEqual([10, 20, 30])
    expect(parseColor('rgb(10 20 30 / 50%)')).toEqual([10, 20, 30])
    expect(parseColor(' Black !important')).toEqual([0, 0, 0])
  })
  it('reads hsl() and hsla(), old and new syntax, with any hue unit', () => {
    expect(parseColor('hsl(0, 0%, 100%)')).toEqual([255, 255, 255])
    expect(parseColor('hsl(0 100% 50%)')).toEqual([255, 0, 0])
    expect(parseColor('hsl(120deg, 100%, 25%)')).toEqual([0, 128, 0])
    expect(parseColor('hsla(240, 100%, 50%, 0.8)')).toEqual([0, 0, 255])
    expect(parseColor('hsl(0.5turn 100% 50% / 1)')).toEqual([0, 255, 255])
    expect(parseColor('HSL(220, 10%, 18%)')).toEqual([41, 44, 50])
    expect(parseColor('hsla(0, 0%, 0%, 0)')).toBeNull()
  })
  it('knows every named colour, the system colours and a var() fallback', () => {
    expect(parseColor('darkslategray')).toEqual([47, 79, 79])
    expect(parseColor('MidnightBlue')).toEqual([25, 25, 112])
    expect(parseColor('rebeccapurple')).toEqual([102, 51, 153])
    expect(parseColor('whitesmoke')).toEqual([245, 245, 245])
    expect(parseColor('WindowText')).toEqual([0, 0, 0])
    expect(parseColor('Canvas')).toEqual([255, 255, 255])
    expect(parseColor('var(--brand-text, #303030)')).toEqual([48, 48, 48])
    expect(parseColor('var(--brand-text)')).toBeNull()
  })
  it("leaves what it doesn't know, and what's see-through", () => {
    expect(parseColor('transparent')).toBeNull()
    expect(parseColor('#fff0')).toBeNull()
    expect(parseColor('#ffffff00')).toBeNull()
    expect(parseColor('inherit')).toBeNull()
    expect(parseColor('currentColor')).toBeNull()
    expect(parseColor('rgba(0,0,0,0)')).toBeNull()
    expect(parseColor('#12')).toBeNull()
  })
})

describe('readableColor', () => {
  it('keeps a colour that already reads on the background', () => {
    expect(readableColor('#ffffff', ONYX)).toBe('#ffffff')
    expect(readableColor('#f5ab00', ONYX)).toBe('#f5ab00')
  })
  it("makes black and greys the theme's text", () => {
    expect(readableColor('#000000', ONYX)).toBe(ONYX.text)
    expect(readableColor('black', ONYX)).toBe(ONYX.text)
    expect(readableColor('#333', ONYX)).toBe(ONYX.text)
  })
  it('makes a dark colour lighter, keeping its hue', () => {
    for (const dark of ['#1f3864', 'rgb(192, 0, 0)', 'navy', '#006400']) {
      const light = readableColor(dark, ONYX)
      expect(light).toMatch(/^#[0-9a-f]{6}$/)
      expect(contrast(parseColor(light)!, BG)).toBeGreaterThanOrEqual(4.5)
    }
    const red = parseColor(readableColor('rgb(192, 0, 0)', ONYX))!
    expect(red[0]).toBeGreaterThan(red[1])
    expect(red[0]).toBeGreaterThan(red[2])
  })
  it("leaves what it can't read", () => {
    expect(readableColor('inherit', ONYX)).toBe('inherit')
  })
})

describe('withoutDarkRules', () => {
  it("drops a mail's own rules for dark mode, and keeps the rest", () => {
    const css =
      'p{color:#222} @media (prefers-color-scheme: dark){ body, td { color:#eee!important } .x{background:#111} } .y{margin:0}'
    expect(withoutDarkRules(css).replace(/\s+/g, ' ')).toBe('p{color:#222} .y{margin:0}')
    expect(withoutDarkRules('@media screen and (max-width: 600px){p{color:red}}')).toContain('max-width')
  })
})

describe('hasOwnDesign', () => {
  it('not a mail whose only backgrounds are for dark mode', () => {
    expect(
      hasOwnDesign(
        doc('<style>@media (prefers-color-scheme: dark){body{background:#111;color:#eee}}</style>x')
      )
    ).toBe(false)
  })
  it('whites written in any way are white', () => {
    for (const white of ['hsl(0, 0%, 100%)', 'white !important', 'rgb(255 255 255)', 'snow', 'Canvas'])
      expect(hasOwnDesign(doc(`<div style="background: ${white}">x</div>`))).toBe(false)
  })
  it('a newsletter with coloured backgrounds, or pictures as backgrounds', () => {
    expect(hasOwnDesign(doc('<table bgcolor="#f1a3f5"><tr><td>x</td></tr></table>'))).toBe(true)
    expect(hasOwnDesign(doc('<div style="background: #1a1a2e; color: #fff">x</div>'))).toBe(true)
    expect(hasOwnDesign(doc('<div style="background-image: url(data:image/png;base64,AA==)">x</div>'))).toBe(
      true
    )
    expect(
      hasOwnDesign(doc('<table><tr><td background="data:image/png;base64,AA==">x</td></tr></table>'))
    ).toBe(true)
    expect(hasOwnDesign(doc('<style>.btn{background:#e8590c;color:#fff}</style><a class="btn">Go</a>'))).toBe(
      true
    )
    expect(hasOwnDesign(doc('<div style="background: linear-gradient(#fff, #eee)">x</div>'))).toBe(true)
  })
  it("a light grey frame around a white card is a newsletter's design too", () => {
    expect(hasOwnDesign(doc('<table bgcolor="#f1f3f5"><tr><td bgcolor="#ffffff">x</td></tr></table>'))).toBe(
      true
    )
  })
  it('not mail on white, or with no backgrounds at all', () => {
    expect(hasOwnDesign(doc('<p style="color:#000">Hi</p>'))).toBe(false)
    expect(
      hasOwnDesign(doc('<body bgcolor="#ffffff"><table bgcolor="white"><tr><td>x</td></tr></table>'))
    ).toBe(false)
    expect(hasOwnDesign(doc('<div style="background-color: #fefefe !important">x</div>'))).toBe(false)
    expect(hasOwnDesign(doc('<style>p{background:transparent;color:#222}</style><p>x</p>'))).toBe(false)
  })
})

describe('themedMail', () => {
  it('leaves mail with a design of its own to be shown as it was made', () => {
    expect(
      themedMail('<table bgcolor="#1a1a2e"><tr><td style="color:#fff">x</td></tr></table>', ONYX)
    ).toBeNull()
  })
  it('makes the colours of simple mail readable, and its white backgrounds go', () => {
    const out = themedMail(
      '<div style="font-family:Arial; color:#000000">Hi <font color="#1f3864">there</font> <span style="color: rgb(192,0,0) !important">now</span></div><table bgcolor="#ffffff"><tr><td style="background-color:#fff;padding:4px">cell</td></tr></table>',
      ONYX
    )!
    const d = doc(out)
    const div = d.querySelector('div')!.getAttribute('style')
    expect(div).toBe(`font-family:Arial; color: ${ONYX.text}`)
    const font = parseColor(d.querySelector('font')!.getAttribute('color')!)!
    expect(contrast(font, BG)).toBeGreaterThanOrEqual(4.5)
    expect(d.querySelector('span')!.getAttribute('style')).toMatch(/^color: #[0-9a-f]{6} !important$/)
    expect(d.querySelector('table')!.hasAttribute('bgcolor')).toBe(false)
    expect(d.querySelector('td')!.getAttribute('style')).toBe('background-color: transparent;padding:4px')
  })
  it("doesn't touch borders' and backgrounds' colours as text colours", () => {
    const out = themedMail('<p style="border-color:#000;background-color:transparent">x</p>', ONYX)!
    expect(doc(out).querySelector('p')!.getAttribute('style')).toBe(
      'border-color:#000;background-color:transparent'
    )
  })
  it('drops white backgrounds however they are written', () => {
    const out = themedMail(
      '<div style="background: hsl(0, 0%, 100%); color: hsl(220, 10%, 18%)">x</div><p style="color: darkslategray">y</p>',
      ONYX
    )!
    const d = doc(out)
    expect(d.querySelector('div')!.getAttribute('style')).toBe(
      `background-color: transparent; color: ${ONYX.text}`
    )
    // A dark colour by name, made lighter
    const p = parseColor(d.querySelector('p')!.getAttribute('style')!.replace('color: ', ''))!
    expect(contrast(p, BG)).toBeGreaterThanOrEqual(4.5)
  })
  it('follows the theme in style sheets too', () => {
    const out = themedMail('<style>p{color:#222} .x{background:#fff}</style><p class="x">x</p>', ONYX)!
    expect(out).toContain(`p{color: ${ONYX.text}}`)
    expect(out).toContain('.x{background-color: transparent}')
  })
})

describe('fixedTextColor', () => {
  const WHITE: [number, number, number] = [255, 255, 255]
  it('leaves text that reads well enough (3:1 or more)', () => {
    expect(fixedTextColor([0, 0, 0], WHITE)).toBeNull()
    expect(fixedTextColor([227, 228, 232], BG)).toBeNull()
    expect(fixedTextColor([118, 118, 118], WHITE)).toBeNull()
  })
  it('makes light text on white darker, and dark text on a dark page lighter, until it reads well', () => {
    const onWhite = fixedTextColor([227, 230, 238], WHITE)!
    expect(contrast(onWhite, WHITE)).toBeGreaterThanOrEqual(4.5)
    const onDark = fixedTextColor([41, 45, 51], BG)!
    expect(contrast(onDark, BG)).toBeGreaterThanOrEqual(4.5)
  })
  it('keeps the hue of a colour', () => {
    const red = fixedTextColor([110, 0, 0], BG)!
    expect(red[0]).toBeGreaterThan(red[1])
    expect(red[0]).toBeGreaterThan(red[2])
  })
  it('on a mid grey, goes whichever way reads better', () => {
    const grey: [number, number, number] = [128, 128, 128]
    const fixed = fixedTextColor([140, 140, 140], grey)!
    expect(contrast(fixed, grey)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('fixContrast', () => {
  it('fixes text too faint against the background behind it, and leaves the rest', () => {
    const d = doc(
      '<p id="a" style="color: rgb(40, 40, 40)">dark on the dark page</p>' +
        '<div style="background-color: rgb(255, 255, 255)"><span id="b" style="color: rgb(230, 230, 230)">light on white</span></div>' +
        '<p id="c" style="color: rgb(230, 230, 230)">fine</p>'
    )
    const changed = fixContrast(d, BG)
    expect(changed).toBe(2)
    const color = (id: string): string => (d.getElementById(id) as HTMLElement).style.color
    expect(color('a')).not.toBe('rgb(40, 40, 40)')
    expect(color('b')).not.toBe('rgb(230, 230, 230)')
    expect(color('c')).toBe('rgb(230, 230, 230)')
  })
  it('finds the background through see-through parents', () => {
    const d = doc('<div style="background-color: rgb(255, 255, 255)"><p><b id="x">x</b></p></div>')
    expect(backgroundBehind(d.getElementById('x')!, BG)).toEqual([255, 255, 255])
    expect(backgroundBehind(d.body, BG)).toEqual(BG)
  })
  it('stops after the limit', () => {
    const d = doc('<p style="color: rgb(40, 40, 40)">a</p>'.repeat(10))
    expect(fixContrast(d, BG, 4)).toBe(3)
  })
})

describe('readableRules', () => {
  const SCOPE = '.ed[data-editor="c1"]'
  /** An editor with what was written in it, on the dark page */
  const editor = (html: string): { d: Document; ed: HTMLElement } => {
    const d = doc(`<div class="ed" data-editor="c1" style="color: rgb(221, 221, 221)">${html}</div>`)
    return { d, ed: d.querySelector<HTMLElement>('.ed')! }
  }
  const shown = (d: Document, id: string): string =>
    d.defaultView!.getComputedStyle(d.getElementById(id)!).color

  it('shows text coloured black in a dark theme readably, and keeps black in the HTML that is sent', () => {
    const { d, ed } = editor(
      '<div>Plain, then <span id="black" style="color: rgb(0, 0, 0);">black</span></div>' +
        '<div><span id="dark" style="color: #1f1f3a;">dark blue</span> and <b>plain</b></div>'
    )
    const sent = ed.innerHTML
    const rules = readableRules(ed, BG, SCOPE)
    expect(rules.split('\n')).toHaveLength(2)
    expect(rules).toContain(`${SCOPE} > :nth-child(1) > :nth-child(1) {`)
    const style = d.createElement('style')
    style.textContent = rules
    d.head.appendChild(style)
    // Shown light while writing: black in the editor's text colour, a colour lighter in its hue
    expect(parseColor(shown(d, 'black'))).toEqual([221, 221, 221])
    expect(contrast(parseColor(shown(d, 'dark'))!, BG)).toBeGreaterThanOrEqual(4.5)
    expect(shown(d, 'dark')).not.toBe(shown(d, 'black'))
    // ...and what's saved and sent is just as it was written
    expect(ed.innerHTML).toBe(sent)
    expect(sent).toContain('style="color: rgb(0, 0, 0);"')
    expect(sent).toContain('style="color: #1f1f3a;"')
  })

  it('leaves colours that read well, text on a highlight of its own, and the quoted original', () => {
    const { ed } = editor(
      '<span style="color: rgb(255, 80, 80);">red</span>' +
        '<span style="color: rgb(0, 0, 0); background-color: rgb(255, 255, 0);">black on yellow</span>' +
        '<blockquote type="cite"><span style="color: rgb(0, 0, 0);">quoted</span></blockquote>'
    )
    expect(readableRules(ed, BG, SCOPE, 'blockquote[type="cite"]')).toBe('')
  })

  it('reads nothing past the limit', () => {
    const { ed } = editor('<span style="color: rgb(0, 0, 0);">a</span>'.repeat(10))
    expect(readableRules(ed, BG, SCOPE, undefined, 4).split('\n')).toHaveLength(3)
  })
})
