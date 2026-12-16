// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  changesForNextcloud,
  cleanSignature,
  fitSize,
  freeName,
  hasWebPictures,
  keepPicturesInside,
  webPictureSources,
  withPicturesInside,
  plainSignature,
  seedSignatures,
  signatureBlock,
  signatureFor,
  signatureText,
  swapPlainSignature,
  withoutSignature,
  withTakenSignature,
  type SignatureSet
} from './mail-signatures'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('seedSignatures', () => {
  it('makes the signature an address had its first, for new messages and replies', () => {
    const set = seedSignatures('<p>Alice Test<br>Design team</p>', 'Signature')
    expect(set.list).toHaveLength(1)
    expect(set.list[0]).toMatchObject({ name: 'Signature', html: '<p>Alice Test<br>Design team</p>' })
    expect(set.forNew).toBe(set.list[0].id)
    expect(set.forReplies).toBe(set.list[0].id)
  })
  it('keeps the lines of one written as text, and its < and & as they are', () => {
    expect(seedSignatures('Alice Test\nR&D <team>', 'Signature', true).list[0].html).toBe(
      'Alice Test<br>R&amp;D &lt;team&gt;'
    )
    expect(seedSignatures('Alice Test\nDesign', 'Signature').list[0].html).toBe('Alice Test<br>Design')
  })
  it('none when there was none', () => {
    expect(seedSignatures(undefined, 'Signature')).toEqual({ list: [], forNew: null, forReplies: null })
    expect(seedSignatures('  ', 'Signature')).toEqual({ list: [], forNew: null, forReplies: null })
  })
})

describe('choosing', () => {
  const set: SignatureSet = {
    list: [
      { id: 'a', name: 'Work', html: 'Work' },
      { id: 'b', name: 'Short', html: 'Short' }
    ],
    forNew: 'a',
    forReplies: 'b'
  }
  it('gives new messages and replies their own', () => {
    expect(signatureFor(set, 'new')?.name).toBe('Work')
    expect(signatureFor(set, 'reply')?.name).toBe('Short')
    expect(signatureFor({ ...set, forReplies: null }, 'reply')).toBeNull()
    expect(signatureFor(undefined, 'new')).toBeNull()
  })
  it('leaves nothing pointing at one deleted', () => {
    expect(withoutSignature(set, 'b')).toMatchObject({ list: [{ id: 'a' }], forNew: 'a', forReplies: null })
  })
  it('names a new one so it can be told apart', () => {
    expect(freeName(set.list, 'Signature')).toBe('Signature')
    expect(freeName([...set.list, { id: 'c', name: 'Signature', html: '' }], 'Signature')).toBe('Signature 2')
  })
})

describe('what goes to Nextcloud Mail', () => {
  const set: SignatureSet = {
    list: [
      { id: 'a', name: 'Work', html: 'Alice Test, Design' },
      { id: 'b', name: 'Short', html: 'Alice' }
    ],
    forNew: 'a',
    forReplies: 'b',
    alsoNextcloud: true
  }
  const edit = (id: string, html: string): SignatureSet => ({
    ...set,
    list: set.list.map((s) => (s.id === id ? { ...s, html } : s))
  })
  it('the one for new messages: its text changed, another one chosen, or none', () => {
    expect(changesForNextcloud(set, edit('a', 'Alice Test, Design team'))).toBe(true)
    expect(changesForNextcloud(set, { ...set, forNew: 'b' })).toBe(true)
    expect(changesForNextcloud(set, { ...set, forNew: null })).toBe(true)
    expect(changesForNextcloud(set, withoutSignature(set, 'a'))).toBe(true)
  })
  it('and when keeping it there is turned on', () => {
    expect(changesForNextcloud({ ...set, alsoNextcloud: false }, set)).toBe(true)
  })
  it('not a new name, the one for replies, or one chosen that reads the same', () => {
    expect(
      changesForNextcloud(set, { ...set, list: set.list.map((s) => ({ ...s, name: `${s.name}!` })) })
    ).toBe(false)
    expect(changesForNextcloud(set, edit('b', 'Alice T.'))).toBe(false)
    expect(changesForNextcloud(set, { ...set, forReplies: 'a' })).toBe(false)
    expect(
      changesForNextcloud(edit('b', 'Alice Test, Design'), {
        ...edit('b', 'Alice Test, Design'),
        forNew: 'b'
      })
    ).toBe(false)
    expect(changesForNextcloud(set, { ...set, alsoNextcloud: false })).toBe(false)
  })
})

describe('a signature taken from Nextcloud Mail', () => {
  it('is for new messages, and replies when none was chosen for them', () => {
    const empty: SignatureSet = { list: [], forNew: null, forReplies: null, alsoNextcloud: true }
    expect(withTakenSignature(empty, '<b>Alice</b>', 'From Nextcloud Mail', 'n')).toEqual({
      list: [{ id: 'n', name: 'From Nextcloud Mail', html: '<b>Alice</b>' }],
      forNew: 'n',
      forReplies: 'n',
      alsoNextcloud: true
    })
  })
  it('keeps the others, and the one for replies; its name told apart', () => {
    const set: SignatureSet = {
      list: [{ id: 'b', name: 'From Nextcloud Mail', html: '' }],
      forNew: null,
      forReplies: 'b'
    }
    expect(withTakenSignature(set, 'Alice', 'From Nextcloud Mail', 'n')).toMatchObject({
      list: [{ id: 'b' }, { id: 'n', name: 'From Nextcloud Mail 2' }],
      forNew: 'n',
      forReplies: 'b'
    })
  })
})

describe('cleanSignature', () => {
  it('keeps formatting, links and pictures kept inside it', () => {
    const html = `<p style="color: #1f3864; text-align: center"><b>Alice</b> <a href="https://example.com">site</a><img src="${PNG}" width="80"></p>`
    expect(cleanSignature(html)).toBe(html)
  })
  it('drops scripts, handlers, script links and pictures from elsewhere', () => {
    const out = cleanSignature(
      '<script>alert(1)</script><style>p{}</style><a href="javascript:alert(1)" onclick="x()">x</a><img src="file:///etc/passwd"><img src="http://example.com/a.png"><p class="hubbub-signature">y</p>'
    )
    expect(out).toBe('<a>x</a><p>y</p>')
  })
  it('tells pictures from the web', () => {
    expect(hasWebPictures('<img src="https://example.com/logo.png">')).toBe(true)
    expect(hasWebPictures(`<img src="${PNG}">`)).toBe(false)
  })
})

describe('pictures from the web kept inside', () => {
  const pasted =
    '<html><body><!--StartFragment--><p><b>Alice Test</b><br><img src="https://example.com/logo.png" width="120" alt="Logo"> <img src="http://example.com/a.gif"><img src="https://example.com/logo.png"><img src="data:image/png;base64,AAAA"><img src="/rel.png"></p><!--EndFragment--></body></html>'

  it('finds each picture from the web once, http or https', () => {
    expect(webPictureSources(pasted)).toEqual(['https://example.com/logo.png', 'http://example.com/a.gif'])
    expect(webPictureSources('<p>no pictures</p>')).toEqual([])
  })

  const logo = { src: PNG, width: 160, height: 48 }

  it('puts the pictures fetched in place, keeping their size and text', () => {
    const out = withPicturesInside(pasted, { 'https://example.com/logo.png': logo })
    expect(out).toContain(`<img src="${PNG}" width="120" alt="Logo">`)
    // One that said no size gets the size a picture from the computer gets
    expect(out).toContain(`<img src="${PNG}" width="160">`)
    expect(out).toContain('<img src="http://example.com/a.gif">')
    expect(withPicturesInside(pasted, {})).toBe(pasted)
  })

  it('shows a large picture made smaller at most as large as it now is, in its shape', () => {
    const big = { src: PNG, width: 600, height: 300, scaled: true }
    const html = (attrs: string): string =>
      withPicturesInside(`<img src="https://x.example/big.png"${attrs}>`, {
        'https://x.example/big.png': big
      })
    expect(html('')).toBe(`<img src="${PNG}" width="300">`)
    expect(html(' width="1200" height="600"')).toBe(`<img src="${PNG}" width="600" height="300">`)
    expect(html(' width="400" height="200"')).toBe(`<img src="${PNG}" width="400" height="200">`)
    expect(html(' width="1200px"')).toBe(`<img src="${PNG}" width="600">`)
    expect(html(' height="900"')).toBe(`<img src="${PNG}" height="300">`)
    expect(html(' width="100%"')).toBe(`<img src="${PNG}" width="100%">`)
  })

  it('leaves the size said alone for a picture not made smaller', () => {
    expect(fitSize({ width: '200', height: null }, { width: 160, height: 48 })).toEqual({
      width: '200',
      height: null
    })
    expect(fitSize({ width: null, height: null }, { width: 500, height: 100 })).toEqual({
      width: '300',
      height: null
    })
  })

  it('fetches each once, keeps what came and tells what didn’t', async () => {
    const asked: string[] = []
    const r = await keepPicturesInside(pasted, async (url) => {
      asked.push(url)
      return url.startsWith('https:') ? logo : null
    })
    expect(asked).toEqual(['https://example.com/logo.png', 'http://example.com/a.gif'])
    expect(r.missed).toEqual(['http://example.com/a.gif'])
    // Cleaned as kept: the picture fetched stays, the http one that couldn't be is left out
    expect(cleanSignature(r.html)).toBe(
      `<p><b>Alice Test</b><br><img src="${PNG}" width="120" alt="Logo"> <img src="${PNG}" width="160"><img src="data:image/png;base64,AAAA"></p>`
    )
  })

  it('doesn’t ask again for what failed before, and takes only pictures back', async () => {
    const asked: string[] = []
    const r = await keepPicturesInside(
      '<img src="https://a.example/1.png"><img src="https://a.example/2.png"><img src="https://a.example/3.png">',
      async (url) => {
        asked.push(url)
        if (url.endsWith('2.png')) throw new Error('offline')
        return url.endsWith('3.png') ? { ...logo, src: 'data:text/html;base64,PHA+' } : logo
      },
      new Set(['https://a.example/1.png'])
    )
    expect(asked).toEqual(['https://a.example/2.png', 'https://a.example/3.png'])
    expect(r.missed).toEqual([
      'https://a.example/1.png',
      'https://a.example/2.png',
      'https://a.example/3.png'
    ])
    expect(webPictureSources(r.html)).toHaveLength(3)
  })
})

describe('in a message', () => {
  it('goes after the "-- " line', () => {
    expect(signatureBlock('Alice')).toBe('<div class="hubbub-signature">-- <br>Alice</div>')
    expect(signatureBlock('')).toBe('')
  })
  it('as text: lines kept, pictures left out, a link with its address', () => {
    expect(
      signatureText(
        `<p><b>Alice Test</b><br>Design team</p><p><img src="${PNG}"><a href="https://example.com">Our site</a> · <a href="mailto:alice@example.test">alice@example.test</a></p>`
      )
    ).toBe('Alice Test\nDesign team\nOur site <https://example.com> · alice@example.test')
    expect(plainSignature('Alice')).toBe('\n\n-- \nAlice')
    expect(plainSignature('')).toBe('')
  })
  it('changed in a plain text message: in place, or before the quote, or at the end', () => {
    const old = '\n\n-- \nWork'
    expect(swapPlainSignature(`Hi${old}\n\nOn Monday Bob wrote:\n> x`, old, '\n\n-- \nShort')).toBe(
      'Hi\n\n-- \nShort\n\nOn Monday Bob wrote:\n> x'
    )
    expect(swapPlainSignature(`Hi${old}`, old, '')).toBe('Hi')
    const text = 'Hi\n\nOn Monday Bob wrote:\n> x'
    expect(swapPlainSignature(text, '', '\n\n-- \nShort', 4)).toBe(
      'Hi\n\n-- \nShort\n\nOn Monday Bob wrote:\n> x'
    )
    expect(swapPlainSignature('Hi\n', '', '\n\n-- \nShort')).toBe('Hi\n\n-- \nShort')
  })
})
