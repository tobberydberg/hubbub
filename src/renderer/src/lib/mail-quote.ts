// A received message's HTML, made fit to go into the composer. Read, a message is shown in a frame of its
// own, where its styles can only touch the message. Quoted (a reply, a forward, a draft opened again),
// it becomes part of Hubbub's own page while it's written: there its <style> sheets, class names and
// positioned boxes could restyle or cover Hubbub itself. So those go, and ordinary formatting (colours,
// fonts, sizes, tables, borders) stays, as the quoted mail should still look like itself.

/** Elements that have no place in a text being written */
const DROPPED =
  'style, link, meta, base, title, script, noscript, iframe, frame, object, embed, form, template'

/** Class names Hubbub's own composer writes, and looks for again (the signature, the quote's first line) */
const OWN_CLASSES = new Set(['hubbub-signature', 'hubbub-quote'])

/** Properties that take a box out of the text's flow, lay it over other things, or animate it */
const UNSAFE_PROPERTY =
  /^(position|z-index|top|left|right|bottom|inset(-.*)?|transform(-.*)?|translate|rotate|scale|perspective(-.*)?|offset(-.*)?|clip|clip-path|mask(-.*)?|content|cursor|pointer-events|animation(-.*)?|transition(-.*)?|will-change|zoom|contain|container(-.*)?|anchor-name|position-.*|view-transition-name|behavior|-moz-binding|--.*)$/

const UNSAFE_VALUE = /!\s*important|\b(fixed|absolute|sticky)\b|expression\s*\(|javascript:|@import|[<>{}]/i

/** A style attribute's declarations, split at the semicolons outside quotes and brackets */
function declarations(style: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < style.length; i++) {
    const ch = style[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && !depth) {
      out.push(style.slice(start, i))
      start = i + 1
    }
  }
  out.push(style.slice(start))
  return out.map((d) => d.trim()).filter(Boolean)
}

/** An inline style without what could reach outside the quoted text */
export function quoteStyle(style: string): string {
  // Comments and escapes can hide a property's name from this (and not from the browser): without them
  const plain = style.replace(/\/\*[\s\S]*?\*\//g, '')
  if (/\\/.test(plain)) return ''
  return declarations(plain)
    .filter((d) => {
      const at = d.indexOf(':')
      if (at <= 0) return false
      const property = d.slice(0, at).trim().toLowerCase()
      const value = d.slice(at + 1)
      return /^[a-z-]+$/.test(property) && !UNSAFE_PROPERTY.test(property) && !UNSAFE_VALUE.test(value)
    })
    .join('; ')
}

/**
 * A message's (already sanitized) HTML for the composer: no style sheets, no class names or ids but the
 * composer's own, no positioned, transformed or !important styles, and no pictures that weren't loaded
 */
export function quoteSafe(html: string): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of [...doc.querySelectorAll(DROPPED)]) el.remove()
  for (const el of [...doc.querySelectorAll('img[data-hubbub-remote]')]) el.remove()
  for (const el of [...doc.body.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      if (name === 'class') {
        const kept = attr.value.split(/\s+/).filter((c) => OWN_CLASSES.has(c))
        if (kept.length) el.setAttribute('class', kept.join(' '))
        else el.removeAttribute(attr.name)
      } else if (name === 'style') {
        const style = quoteStyle(attr.value)
        if (style) el.setAttribute('style', style)
        else el.removeAttribute(attr.name)
      } else if (
        name === 'id' ||
        name === 'name' ||
        name.startsWith('on') ||
        name === 'contenteditable' ||
        name === 'draggable' ||
        name === 'tabindex' ||
        name === 'slot' ||
        name === 'part' ||
        name === 'is' ||
        name === 'popover'
      )
        el.removeAttribute(attr.name)
    }
  }
  return doc.body.innerHTML
}
