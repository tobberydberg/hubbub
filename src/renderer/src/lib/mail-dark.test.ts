// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { contrast, hasOwnDesign, parseColor, readableColor, themedMail } from './mail-dark'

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
  it("leaves what it doesn't know, and what's see-through", () => {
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

describe('hasOwnDesign', () => {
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
  it('follows the theme in style sheets too', () => {
    const out = themedMail('<style>p{color:#222} .x{background:#fff}</style><p class="x">x</p>', ONYX)!
    expect(out).toContain(`p{color: ${ONYX.text}}`)
    expect(out).toContain('.x{background-color: transparent}')
  })
})
