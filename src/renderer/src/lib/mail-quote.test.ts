// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { quoteSafe, quoteStyle } from './mail-quote'

describe('quoteStyle', () => {
  it('keeps ordinary formatting', () => {
    const style =
      'color: #c00; font-family: "Helvetica Neue", Arial; font-size: 14px; background: rgb(1, 2, 3); border: 1px solid #ccc; padding: 4px 8px; text-align: center; width: 600px'
    expect(quoteStyle(style)).toBe(style)
  })
  it('drops what lays a box over the app or takes it out of the text', () => {
    expect(quoteStyle('position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 99999')).toBe(
      'width: 100%; height: 100%'
    )
    expect(quoteStyle('POSITION : absolute; INSET: 0; color: red')).toBe('color: red')
    expect(quoteStyle('transform: scale(50); translate: 10px; inset-inline: 0; color: red')).toBe(
      'color: red'
    )
    expect(quoteStyle('color: red !important; display: none ! important; margin: 0')).toBe('margin: 0')
    expect(quoteStyle('display: fixed; float: left')).toBe('float: left')
    expect(quoteStyle('pointer-events: none; cursor: none; animation: x 1s; --center-channel-bg: red')).toBe(
      ''
    )
  })
  it('isn’t fooled by comments, escapes, quotes or brackets', () => {
    expect(quoteStyle('pos/**/ition: fixed; color: red')).toBe('color: red')
    expect(quoteStyle('po\\73ition: fixed; color: red')).toBe('')
    expect(quoteStyle('background: url("a;position:fixed"); color: red')).toBe('color: red')
    expect(quoteStyle('font-family: "a; b"; color: red')).toBe('font-family: "a; b"; color: red')
    expect(quoteStyle('color: red; } body { display: none')).toBe('color: red')
    expect(quoteStyle('width: expression(alert(1)); color: red')).toBe('color: red')
  })
})

describe('quoteSafe', () => {
  it('keeps a mail looking like itself', () => {
    const html =
      '<table width="600" cellpadding="4" bgcolor="#ffffff" style="border: 1px solid #ccc"><tbody><tr><td align="center" style="color: #333; font-family: Arial">Hi <b>there</b> <font color="red" size="2">!</font> <a href="https://example.com/" target="_blank" rel="noopener noreferrer">link</a><img src="data:image/png;base64,iVBORw0KGgo=" alt="x" width="10"></td></tr></tbody></table>'
    expect(quoteSafe(html)).toBe(html)
  })
  it('takes out style sheets, with whatever they would do to the app', () => {
    const out = quoteSafe(
      '<style>body, .app, #root { display: none !important } .sidebar { position: fixed }</style><p>Hello</p><style media="all">* { color: red }</style>'
    )
    expect(out).toBe('<p>Hello</p>')
  })
  it('takes out class names and ids, so the app’s own styles and lookups can’t be borrowed', () => {
    const out = quoteSafe(
      '<div class="modal-overlay btn btn-danger" id="root"><a class="sidebar" name="top" href="https://example.com/">x</a></div>'
    )
    expect(out).toBe('<div><a href="https://example.com/">x</a></div>')
  })
  it('keeps the composer’s own signature mark, of a draft opened again', () => {
    expect(quoteSafe('<div class="hubbub-signature other">-- <br>Anna</div>')).toBe(
      '<div class="hubbub-signature">-- <br>Anna</div>'
    )
  })
  it('takes the overlay out of an overlay', () => {
    const out = quoteSafe(
      '<div style="position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:#fff">Your session expired. <a href="https://evil.example/login">Sign in again</a></div>'
    )
    expect(out).not.toMatch(/position|z-index|top:|left:/)
    expect(out).toContain('background:#fff')
    expect(out).toContain('Sign in again')
  })
  it('takes out handlers, forms, scripts and pictures that weren’t loaded', () => {
    const out = quoteSafe(
      '<p onclick="x()" contenteditable="false" tabindex="1">a</p><form action="https://evil.example"><input name="pw"></form><img data-hubbub-remote="0" alt="tracker"><script>alert(1)</script><base href="https://evil.example/"><object data="x"></object>'
    )
    expect(out).toBe('<p>a</p>')
  })
  it('gives nothing for nothing', () => {
    expect(quoteSafe('')).toBe('')
  })
})
