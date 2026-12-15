// A message read in a dark theme. Most mail is written for a white page: dark text, sometimes a colour or
// two, no background of its own. That mail follows the theme, as the composer does: the theme's text and
// background, white backgrounds dropped, and colours too dark to read on the theme's background made
// lighter (keeping their hue; greys and black become the theme's text colour). Mail with a design of its
// own (a newsletter with coloured backgrounds or background pictures) is shown as it was made, on white:
// changing its colours would break it, and on white it reads as the sender meant. Once drawn, a last pass
// (fixContrast) makes any text still too faint against what's behind it readable: colours written in
// ways not understood here, or set by the mail's own style sheet.

/** The theme's colours the message follows */
export interface MailColors {
  text: string
  background: string
  link: string
}

export type Rgb = [number, number, number]

/** CSS's named colours */
const NAMED: Record<string, Rgb> = Object.fromEntries(
  (
    'aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc ' +
    'bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a ' +
    'burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 ' +
    'cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b ' +
    'darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 ' +
    'darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 ' +
    'darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b ' +
    'darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 ' +
    'deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff ' +
    'firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ' +
    'ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f ' +
    'grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 ' +
    'khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd ' +
    'lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 ' +
    'lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a ' +
    'lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 ' +
    'lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 ' +
    'magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 ' +
    'mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a ' +
    'mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa ' +
    'mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 ' +
    'olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa ' +
    'palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 ' +
    'peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 ' +
    'rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 ' +
    'salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 ' +
    'skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa ' +
    'springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 ' +
    'turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 ' +
    'yellowgreen:9acd32'
  )
    .split(' ')
    .map((pair) => {
      const [name, value] = pair.split(':')
      return [name, [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb]
    })
)

/**
 * The system colours, as they are on a light page: the text ones black, the page ones white (mail is
 * written on white, so that's what the sender saw)
 */
const SYSTEM: Record<string, Rgb> = {
  canvastext: [0, 0, 0],
  windowtext: [0, 0, 0],
  fieldtext: [0, 0, 0],
  buttontext: [0, 0, 0],
  menutext: [0, 0, 0],
  captiontext: [0, 0, 0],
  infotext: [0, 0, 0],
  graytext: [109, 109, 109],
  linktext: [0, 0, 238],
  visitedtext: [85, 26, 139],
  activetext: [255, 0, 0],
  canvas: [255, 255, 255],
  window: [255, 255, 255],
  field: [255, 255, 255],
  background: [255, 255, 255],
  highlighttext: [255, 255, 255],
  buttonface: [240, 240, 240],
  buttonhighlight: [240, 240, 240],
  threedface: [240, 240, 240],
  menu: [240, 240, 240],
  infobackground: [255, 255, 225],
  highlight: [0, 120, 215]
}

/** A number of a colour function: a plain one or a percentage of `full` */
const amount = (x: string, full: number): number =>
  x.endsWith('%') ? (parseFloat(x) / 100) * full : parseFloat(x)

/** An alpha (0 to 1) */
const alphaOf = (x: string | undefined): number => (x === undefined ? 1 : amount(x, 1))

/** A hue in turns (0 to 1) */
function hueOf(x: string): number {
  const n = parseFloat(x)
  const turns = x.endsWith('turn')
    ? n
    : x.endsWith('rad')
      ? n / (2 * Math.PI)
      : x.endsWith('grad')
        ? n / 400
        : n / 360
  return turns - Math.floor(turns)
}

const NUMBER = '[-+]?[\\d.]+(?:e[-+]?\\d+)?'
/** rgb()/rgba()/hsl()/hsla(), with commas or spaces, and an alpha after a comma or a slash */
const FUNCTION = new RegExp(
  `^(rgba?|hsla?)\\(\\s*(${NUMBER}(?:deg|g?rad|turn|%)?)[\\s,]+(${NUMBER}%?)[\\s,]+(${NUMBER}%?)\\s*(?:[,/]\\s*(${NUMBER}%?)\\s*)?\\)$`
)

/**
 * A CSS colour as red, green and blue, or null for one this doesn't know or that's see-through (left as
 * it is). Knows hex, rgb() and hsl() (old and new syntax), every named colour, the system colours, and
 * the fallback in a var()
 */
export function parseColor(value: string): Rgb | null {
  const v = value
    .trim()
    .toLowerCase()
    .replace(/\s*!important$/, '')
  if (NAMED[v]) return NAMED[v]
  if (SYSTEM[v]) return SYSTEM[v]
  let m = /^#([0-9a-f]{3,4})$/.exec(v)
  if (m)
    return m[1].length === 4 && m[1][3] === '0'
      ? null
      : ([0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as Rgb)
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(v)
  if (m) {
    if (m[2] !== undefined && parseInt(m[2], 16) / 255 < 0.1) return null
    return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb
  }
  // var(--name, fallback): what the mail falls back to (its variables aren't known here)
  m = /^var\(\s*--[\w-]+\s*,\s*(.+)\)$/.exec(v)
  if (m) return parseColor(m[1])
  m = FUNCTION.exec(v)
  if (!m) return null
  if (alphaOf(m[5]) < 0.1) return null
  if (m[1].startsWith('rgb'))
    return [m[2], m[3], m[4]].map((x) => Math.max(0, Math.min(255, Math.round(amount(x, 255))))) as Rgb
  const clamp = (x: number): number => Math.max(0, Math.min(1, x))
  return fromHsl(hueOf(m[2]), clamp(amount(m[3], 100) / 100), clamp(amount(m[4], 100) / 100))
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

/** The colour in a background shorthand ("#fff no-repeat", "hsl(0, 0%, 100%) !important"), if any */
function backgroundColor(value: string): Rgb | null {
  for (const word of value
    .trim()
    .toLowerCase()
    .replace(/\s*!important$/, '')
    .split(/\s+(?![^(]*\))/)) {
    const c = parseColor(word)
    if (c) return c
  }
  return null
}

/** Whether a background (a CSS value) makes the mail one with a design of its own */
function designed(value: string): boolean {
  if (/url\(|gradient\(/i.test(value)) return true
  const c = backgroundColor(value)
  return !!c && !whitish(c)
}

/**
 * A style sheet without its rules for dark mode (@media (prefers-color-scheme: dark) { … }): the mail's
 * own dark colours aren't a design of its own (they only apply to a dark page)
 */
export function withoutDarkRules(css: string): string {
  let out = css
  for (;;) {
    const m = /@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{/i.exec(out)
    if (!m) return out
    let depth = 1
    let i = m.index + m[0].length
    for (; i < out.length && depth; i++) depth += out[i] === '{' ? 1 : out[i] === '}' ? -1 : 0
    out = out.slice(0, m.index) + out.slice(i)
  }
}

/** Whether the mail has backgrounds of its own (other than white) or background pictures */
export function hasOwnDesign(doc: Document): boolean {
  for (const style of doc.querySelectorAll('style')) {
    for (const m of withoutDarkRules(style.textContent ?? '').matchAll(
      /background(?:-color|-image)?\s*:\s*([^;}]+)/gi
    ))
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
        if (/url\(|gradient\(/i.test(value)) return whole
        const c = backgroundColor(value)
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

// The last pass, in the frame once the mail is drawn

/** Below this, text is too faint against what's behind it */
const FAINT = 3

/**
 * A text colour for a background it's too faint on (contrast under 3:1), or null when it reads well
 * enough: lighter on a dark background, darker on a light one, keeping its hue, until it reads well
 * (4.5:1)
 */
export function fixedTextColor(text: Rgb, background: Rgb): Rgb | null {
  if (contrast(text, background) >= FAINT) return null
  const lighter = contrast([255, 255, 255], background) >= contrast([0, 0, 0], background)
  const [h, s, l] = toHsl(text)
  const sat = Math.min(s, 0.6)
  for (let step = 0; step <= 50; step++) {
    const light = lighter ? l + ((1 - l) * step) / 50 : l - (l * step) / 50
    const next = fromHsl(h, sat, light)
    if (contrast(next, background) >= READABLE) return next
  }
  return lighter ? [255, 255, 255] : [0, 0, 0]
}

/** A computed colour ("rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)") with its alpha */
function computed(value: string): [Rgb, number] | null {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(
    value.trim()
  )
  if (!m) return null
  return [[m[1], m[2], m[3]].map((x) => Math.round(parseFloat(x))) as Rgb, alphaOf(m[4])]
}

const blend = (top: Rgb, alpha: number, under: Rgb): Rgb =>
  top.map((x, i) => Math.round(x * alpha + under[i] * (1 - alpha))) as Rgb

/**
 * What's behind an element: the backgrounds of it and its parents down to the first solid one (or
 * `page`, what's behind the whole frame), or null under a background picture (what's behind the text
 * can't be told)
 */
export function backgroundBehind(el: Element, page: Rgb, cache = new Map<Element, Rgb | null>()): Rgb | null {
  if (cache.has(el)) return cache.get(el)!
  const win = el.ownerDocument.defaultView
  const style = win?.getComputedStyle(el)
  let result: Rgb | null
  if (!style) result = page
  else if (style.backgroundImage && style.backgroundImage !== 'none') result = null
  else {
    const own = computed(style.backgroundColor)
    const parent = el.parentElement
    if (own && own[1] >= 0.99) result = own[0]
    else {
      const under = parent ? backgroundBehind(parent, page, cache) : page
      result = !under ? null : own && own[1] > 0.01 ? blend(own[0], own[1], under) : under
    }
  }
  cache.set(el, result)
  return result
}

const hasText = (el: Element): boolean =>
  !/^(STYLE|SCRIPT|TITLE|HEAD)$/.test(el.tagName) &&
  [...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.textContent ?? ''))

/**
 * Makes the text in a drawn mail readable where it's too faint against what's behind it (`page`: the
 * colour behind the frame). Looks at no more than `limit` elements, for very long mail. Says how many
 * it changed.
 */
export function fixContrast(doc: Document, page: Rgb, limit = 4000): number {
  const win = doc.defaultView
  if (!win || !doc.body) return 0
  const cache = new Map<Element, Rgb | null>()
  let changed = 0
  let seen = 0
  for (const el of [doc.body, ...doc.body.querySelectorAll('*')]) {
    if (++seen > limit) break
    if (!hasText(el)) continue
    const text = computed(win.getComputedStyle(el).color)
    const behind = backgroundBehind(el, page, cache)
    if (!text || !behind) continue
    const fixed = fixedTextColor(text[0], behind)
    if (!fixed) continue
    ;(el as HTMLElement).style?.setProperty('color', hex(fixed), 'important')
    changed++
  }
  return changed
}

// While writing: what the writer coloured themselves

/** Where an element is under `root`, as a selector: `scope` (which selects root), then each step down */
function placeOf(el: Element, root: Element, scope: string): string | null {
  const steps: string[] = []
  for (let at: Element | null = el; at !== root; at = at.parentElement) {
    if (!at?.parentElement) return null
    steps.unshift(`:nth-child(${[...at.parentElement.children].indexOf(at) + 1})`)
  }
  return [scope, ...steps].join(' > ')
}

/**
 * Colours that only show while writing, for text in the editor `root` too faint against what's behind it
 * (black chosen in a dark theme): a CSS rule for each such element, naming it by its place under `root`
 * (`page`: the colour behind the editor; `scope`: a selector for root). Black and greys show in the
 * editor's own text colour, other colours lighter in their hue. Nothing in the editor itself changes, so
 * what's saved and sent keeps the colour chosen. Read with these rules off. What `skip` matches (the
 * quoted original, which has a rule of its own) is left out.
 */
export function readableRules(root: Element, page: Rgb, scope: string, skip?: string, limit = 2000): string {
  const win = root.ownerDocument.defaultView
  if (!win) return ''
  const own = win.getComputedStyle(root).color
  const ownText = computed(own)?.[0] ?? parseColor(own)
  const cache = new Map<Element, Rgb | null>()
  const rules: string[] = []
  let seen = 0
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (++seen > limit) break
    if (!hasText(el) || (skip && el.closest(skip))) continue
    const color = win.getComputedStyle(el).color
    const text = computed(color)?.[0] ?? parseColor(color)
    const behind = backgroundBehind(el, page, cache)
    if (!text || !behind) continue
    let fixed = fixedTextColor(text, behind)
    if (fixed && ownText && toHsl(text)[1] < 0.15 && contrast(ownText, behind) >= READABLE) fixed = ownText
    const place = fixed && placeOf(el, root, scope)
    if (fixed && place) rules.push(`${place} { color: ${hex(fixed)} !important; }`)
  }
  return rules.join('\n')
}
