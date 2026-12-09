// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { collapsesOnClick } from './mail-reader'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('collapsesOnClick', () => {
  const head = (): HTMLElement => {
    document.body.innerHTML = `<header id="h"><span id="avatar">AT</span><div class="who"><button id="from"><b id="name">Alice</b></button>
      <span id="address">alice@example.test</span><button id="to">To: Bob</button></div><span id="date">9 Dec</span>
      <button id="star"><svg id="icon"></svg></button><a id="link" href="#">x</a></header>`
    return document.getElementById('h') as HTMLElement
  }
  const at = (id: string): Element => document.getElementById(id) as Element

  it('collapses on a click on the bar itself, its date, picture or address', () => {
    expect(collapsesOnClick(head(), '')).toBe(true)
    expect(collapsesOnClick(at('date'), '')).toBe(true)
    expect(collapsesOnClick(at('avatar'), '')).toBe(true)
    expect(collapsesOnClick(at('address'), '')).toBe(true)
    // A click on the text itself
    expect(collapsesOnClick(at('date').firstChild, '')).toBe(true)
  })
  it('leaves the bar’s buttons and links to do what they do', () => {
    head()
    for (const id of ['from', 'name', 'to', 'star', 'icon', 'link'])
      expect(collapsesOnClick(at(id), '')).toBe(false)
  })
  it('not when text was just selected in it', () => {
    head()
    expect(collapsesOnClick(at('address'), 'alice@example.test')).toBe(false)
    expect(collapsesOnClick(at('address'), '   ')).toBe(true)
  })
  it('not without an element', () => {
    expect(collapsesOnClick(null, '')).toBe(false)
  })
})
