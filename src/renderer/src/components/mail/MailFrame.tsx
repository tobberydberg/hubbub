import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deceptiveLink } from '@renderer/lib/mail-trust'
import { setApp } from '@renderer/store/app'
import { QUOTED } from '@renderer/lib/mail-quoted'
import {
  backgroundBehind,
  fixContrast,
  parseColor,
  themedMail,
  type MailColors
} from '@renderer/lib/mail-dark'
import { resolveTheme } from '@renderer/lib/themes'
import { usePrefs } from '@renderer/store/prefs'
import { forwardKeys } from '../common/a11y'

// A message's text, shown in a frame of its own: no scripts run in it (it's sandboxed, and its HTML was
// cleaned in the main process), nothing loads from the internet (the window's rules and its own forbid
// it), and its styles can't touch Hubbub's. The frame grows to the height of the text. Links open in the
// browser; one whose text names another site than it goes to asks first. In a dark theme, mail without a
// design of its own follows the theme; mail with its own backgrounds is shown on white, as it was made,
// and so is any mail asked for as it was sent. A mail on white is told it's on a light page, so its own
// rules for dark mode don't make its text light. Once a mail is drawn in a dark theme (unless shown as
// sent), text still too faint against what's behind it is made readable.

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"

/** On the frame's <html> while the quoted earlier messages are folded away (see lib/mail-quoted.ts) */
const HIDE_QUOTED = 'hubbub-hide-quoted'

/**
 * `themed`: the dark theme's colours an HTML message follows (see lib/mail-dark.ts); `mode` tells a mail
 * adapted to a dark theme from the same shown as sent (so the frame draws it again). Plain text is drawn
 * in the theme's colours on no background of its own, so it declares the theme's colour scheme
 * (`dark`): a frame whose scheme differs from Hubbub's gets an opaque page of its own, white for light,
 * and the theme's light text would be drawn on it.
 */
export function frameDoc(
  html: string,
  plain: boolean,
  themed: MailColors | null,
  mode: string,
  dark = false
): string {
  const css = themed
    ? `:root{color-scheme:dark}body{font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${themed.text};background:transparent;}
a{color:${themed.link}}`
    : plain
      ? `:root{color-scheme:${dark ? 'dark' : 'light'}}body{font:14px/1.55 var(--font,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif);color:${color('--center-channel-color', '#3f4350')};background:transparent;}
a{color:${color('--link-color', '#386fe5')}}`
      : `:root{color-scheme:light}body{font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#222;background:#fff;}`
  return `<!doctype html><html class="${HIDE_QUOTED}" data-mode="${mode}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">
<style>html,body{margin:0;padding:0}body{padding:${plain ? '0' : '12px'};overflow-wrap:anywhere;word-break:break-word}
${css}
img{max-width:100%;height:auto}pre{white-space:pre-wrap}
blockquote[type=cite],blockquote{margin:0 0 0 4px;padding-left:10px;border-left:3px solid #c8cbd2;color:inherit}
img[data-hubbub-remote]{display:none}
a.hubbub-deceptive{outline:2px solid #d24b4e;outline-offset:1px;border-radius:2px}
html.${HIDE_QUOTED} .${QUOTED}{display:none!important}
</style></head><body>${html}</body></html>`
}

function color(name: string, fallback: string): string {
  return getComputedStyle(document.body).getPropertyValue(name).trim() || fallback
}

export function MailFrame({
  html,
  plain,
  showQuoted = false,
  asSent = false,
  onLink
}: {
  html: string
  plain: boolean
  /** The quoted earlier messages marked in it shown (they're folded away otherwise) */
  showQuoted?: boolean
  /** In a dark theme: shown on white as it was sent, its colours not adapted */
  asSent?: boolean
  /** A mailto: link clicked */
  onLink?: (href: string) => void
}) {
  const { t } = useTranslation(['mail', 'common'])
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(80)
  // In a dark theme, mail without a design of its own follows the theme (as the composer does)
  const theme = resolveTheme(usePrefs((s) => s.theme))
  const adapt = theme.dark && !plain && !asSent
  const { centerChannelColor: text, centerChannelBg: background, linkColor: link } = theme
  const themed = useMemo(() => {
    if (!adapt) return null
    const colors = { text, background, link }
    const out = themedMail(html, colors)
    return out === null ? null : { html: out, colors }
  }, [adapt, html, text, background, link])
  const quotedShown = useRef(showQuoted)
  quotedShown.current = showQuoted
  /** The page behind the text when it's made readable (null: it isn't) */
  const page = useRef<string | null>(null)
  page.current = adapt ? background : null

  useEffect(() => {
    const el = frame.current
    const doc = el?.contentDocument
    if (!el || !doc?.body) return
    doc.documentElement.classList.toggle(HIDE_QUOTED, !showQuoted)
    // Measured with no height of its own: the text is shorter than the frame when the quote folds away
    el.style.height = '0px'
    const fits = Math.max(40, doc.documentElement.scrollHeight)
    el.style.height = `${fits}px`
    setHeight(fits)
  }, [showQuoted])

  useEffect(() => {
    const el = frame.current
    if (!el) return
    let observer: ResizeObserver | null = null
    const ready = (): void => {
      const doc = el.contentDocument
      if (!doc?.body) return
      doc.documentElement.classList.toggle(HIDE_QUOTED, !quotedShown.current)
      if (page.current) {
        // What's behind the frame: the message's card, or the theme's background
        const behind = parseColor(page.current)
        const card = behind && backgroundBehind(el, behind)
        if (card) fixContrast(doc, card)
      }
      const fit = (): void => setHeight(Math.max(40, doc.documentElement.scrollHeight))
      fit()
      observer?.disconnect()
      observer = new ResizeObserver(fit)
      observer.observe(doc.body)
      // F6, the Menu key and Mail's letters work from a link in the text too
      forwardKeys(doc, el)
      for (const a of doc.querySelectorAll('a[href]')) {
        if (deceptiveLink(a.textContent ?? '', a.getAttribute('href') ?? '')) {
          a.classList.add('hubbub-deceptive')
          a.setAttribute('title', t('frame.linkGoesTo', { href: a.getAttribute('href') }))
        }
      }
      doc.addEventListener('click', (e) => {
        const a = (e.target as Element | null)?.closest?.('a[href]')
        if (!a) return
        e.preventDefault()
        const href = a.getAttribute('href') ?? ''
        if (/^mailto:/i.test(href)) {
          onLink?.(href)
          return
        }
        if (!/^https?:/i.test(href)) return
        if (a.classList.contains('hubbub-deceptive')) {
          setApp({
            modal: {
              type: 'confirm',
              title: t('frame.openTitle'),
              body: t('frame.openBody', { text: (a.textContent ?? '').trim(), href }),
              confirmLabel: t('common:actions.open'),
              danger: true,
              onConfirm: () => void window.hubbub.app.openExternal(href)
            }
          })
        } else void window.hubbub.app.openExternal(href)
      })
    }
    el.addEventListener('load', ready)
    return () => {
      el.removeEventListener('load', ready)
      observer?.disconnect()
    }
  }, [html, onLink, t])

  return (
    <iframe
      ref={frame}
      className={`mail-frame${plain ? ' plain' : themed ? ' themed' : ''}`}
      title={t('frame.title')}
      sandbox="allow-same-origin"
      srcDoc={frameDoc(
        themed?.html ?? html,
        plain,
        themed?.colors ?? null,
        adapt ? 'adapted' : 'sent',
        theme.dark
      )}
      // The page's colour scheme (prefers-color-scheme) in the frame: light for mail shown on white, the
      // theme's for plain text (which follows the theme)
      style={{ height, colorScheme: plain ? (theme.dark ? 'dark' : 'light') : themed ? 'dark' : 'light' }}
    />
  )
}
