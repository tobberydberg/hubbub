// A message read in a dark theme. Most mail is written for a white page: dark text, sometimes a colour or
// two, no background of its own. That mail follows the theme, as the composer does: the theme's text and
// background, white backgrounds dropped, and colours too dark to read on the theme's background made
// lighter (keeping their hue; greys and black become the theme's text colour). Mail with a design of its
// own (a newsletter with coloured backgrounds or background pictures) is shown as it was made, on white:
// changing its colours would break it, and on white it reads as the sender meant.

/** The theme's colours the message follows */
export interface MailColors {
  text: string
  background: string
  link: string
}

type Rgb = [number, number, number]

const NAMED: Record<string, Rgb> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  dimgray: [105, 105, 105],
  dimgrey: [105, 105, 105],
  darkgray: [169, 169, 169],
  darkgrey: [169, 169, 169],
  red: [255, 0, 0],
  maroon: [128, 0, 0],
  darkred: [139, 0, 0],
  green: [0, 128, 0],
  darkgreen: [0, 100, 0],
  navy: [0, 0, 128],
  darkblue: [0, 0, 139],
  blue: [0, 0, 255],
  purple: [128, 0, 128],
  teal: [0, 128, 128],
  olive: [128, 128, 0],
  brown: [165, 42, 42]
}

/** A CSS colour as red, green and blue, or null for one this doesn't know (left as it is) */
export function parseColor(value: string): Rgb | null {
  const v = value
    .trim()
    .toLowerCase()
    .replace(/\s*!important$/, '')
  if (NAMED[v]) return NAMED[v]
  let m = /^#([0-9a-f]{3,4})$/.exec(v)
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as Rgb
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(v)
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(v)
  if (m) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    if (alpha < 0.1) return null
    return [m[1], m[2], m[3]].map((x) => Math.min(255, Math.round(parseFloat(x)))) as Rgb
  }
  return null
}

const hex = (c: Rgb): string => `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`

function luminance([r, g, b]: Rgb): number {
  const ch = (x: number): number => {
    const s = x / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

/** The WCAG contrast of two colours (1 to 21) */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255]
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === rr ? (gg - bb) / d + (gg < bb ? 6 : 0) : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (!s) return [l, l, l].map((x) => Math.round(x * 255)) as Rgb
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const ch = (t: number): number => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)].map((x) => Math.round(x * 255)) as Rgb
}

/** Enough to read text by (WCAG AA) */
const READABLE = 4.5

/**
 * A text colour readable on the theme's background: as it is when it already is; a grey (or black) as
 * the theme's text; a colour made lighter, keeping its hue
 */
export function readableColor(value: string, colors: MailColors): string {
  const c = parseColor(value)
  const bg = parseColor(colors.background)
  if (!c || !bg || contrast(c, bg) >= READABLE) return value
  const [h, s, l] = toHsl(c)
  if (s < 0.15) return colors.text
  for (let light = l; light <= 1; light += 0.02) {
    const next = fromHsl(h, Math.max(s, 0.5), light)
    if (contrast(next, bg) >= READABLE) return hex(next)
  }
  return colors.text
}

/**
 * A background that is white or as good as (#f6f6f6 and lighter): what most mail is written on, and
 * dropped here. A light grey is already design: a newsletter's frame around its white card.
 */
const whitish = (c: Rgb): boolean => luminance(c) >= 0.92

const BACKGROUND_DECL = /(^|;)\s*background(-color|-image)?\s*:\s*([^;]+)/gi

/** Whether a background (a CSS value) makes the mail one with a design of its own */
function designed(value: string): boolean {
  const v = value.trim().toLowerCase()
  if (/url\(|gradient\(/.test(v)) return true
  // The colour in a shorthand ("#fff no-repeat"), or keywords that set none
  for (const word of v.replace(/\s*!important$/, '').split(/\s+(?![^(]*\))/)) {
    const c = parseColor(word)
    if (c && !whitish(c)) return true
  }
  return false
}

/** Whether the mail has backgrounds of its own (other than white) or background pictures */
export function hasOwnDesign(doc: Document): boolean {
  for (const style of doc.querySelectorAll('style')) {
    for (const m of (style.textContent ?? '').matchAll(/background(?:-color|-image)?\s*:\s*([^;}]+)/gi))
      if (designed(m[1])) return true
  }
  for (const el of doc.querySelectorAll('[bgcolor], [background], [style*="background" i]')) {
    const bg = el.getAttribute('bgcolor')
    const parsed = bg ? parseColor(bg) : null
    if (parsed && !whitish(parsed)) return true
    if (el.getAttribute('background')) return true
    for (const m of (el.getAttribute('style') ?? '').matchAll(BACKGROUND_DECL))
      if (designed(m[3])) return true
  }
  return false
}

/** A style attribute (or a style sheet's text) with its text colours readable and white backgrounds gone */
function themedStyle(style: string, colors: MailColors): string {
  return style
    .replace(
      /(^|[;{\s])color\s*:\s*([^;}!]+)(\s*!important)?/gi,
      (_whole, before: string, value: string, important = '') =>
        `${before}color: ${readableColor(value.trim(), colors)}${important ? ' !important' : ''}`
    )
    .replace(
      /(^|[;{\s])background(-color)?\s*:\s*([^;}]+)/gi,
      (whole, before: string, _kind: string, value: string) => {
        const c = parseColor(value.trim().split(/\s+/)[0])
        return c && whitish(c) ? `${before}background-color: transparent` : whole
      }
    )
}

/**
 * A message's (sanitized) HTML made to follow a dark theme, or null when it has a design of its own and
 * is to be shown as it was made, on white
 */
export function themedMail(html: string, colors: MailColors): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (hasOwnDesign(doc)) return null
  for (const style of doc.querySelectorAll('style'))
    style.textContent = themedStyle(style.textContent ?? '', colors)
  for (const el of doc.body.querySelectorAll('*')) {
    const style = el.getAttribute('style')
    if (style) el.setAttribute('style', themedStyle(style, colors))
    const color = el.getAttribute('color')
    if (color) el.setAttribute('color', readableColor(color, colors))
    if (el.hasAttribute('bgcolor')) el.removeAttribute('bgcolor')
  }
  return doc.head.innerHTML + doc.body.innerHTML
}
