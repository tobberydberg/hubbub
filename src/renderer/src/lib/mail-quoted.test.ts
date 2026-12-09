// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { markQuoted, QUOTED } from './mail-quoted'

/** What stays to read and what's folded away, as text */
function split(html: string): { shown: string; folded: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const folded = [...doc.body.querySelectorAll(`.${QUOTED}`)]
    .filter((el) => !el.parentElement?.closest(`.${QUOTED}`))
    .map((el) => el.textContent)
    .join(' ')
  for (const el of [...doc.body.querySelectorAll(`.${QUOTED}`)]) el.remove()
  const norm = (s: string | null): string => (s ?? '').replace(/\s+/g, ' ').trim()
  return { shown: norm(doc.body.textContent), folded: norm(folded) }
}

const html = (h: string, subject = 'Re: Plan') => markQuoted(h, { plain: false, subject })
const plain = (h: string, subject = 'Re: Plan') => markQuoted(h, { plain: true, subject })

describe('markQuoted, HTML', () => {
  it("folds Gmail's quote chain, outermost", () => {
    const r = html(
      '<div dir="ltr">Step 3 is done.<br>Bob</div><br><div class="gmail_quote"><div class="gmail_attr">On Mon, Bob wrote:</div><blockquote class="gmail_quote">Earlier<div class="gmail_quote">Older</div></blockquote></div>'
    )
    expect(r.found).toBe(true)
    expect(split(r.html)).toEqual({ shown: 'Step 3 is done.Bob', folded: 'On Mon, Bob wrote:EarlierOlder' })
  })
  it("folds Outlook's quoted message after divRplyFwdMsg, with the line above it", () => {
    const r = html(
      '<div><p>Sounds good.</p></div><hr style="width:98%"><div id="divRplyFwdMsg"><b>From:</b> Bob<br><b>Sent:</b> Monday</div><div><p>Can we meet?</p></div>'
    )
    expect(split(r.html)).toEqual({ shown: 'Sounds good.', folded: 'From: BobSent: Monday Can we meet?' })
    const doc = new DOMParser().parseFromString(r.html, 'text/html')
    expect(doc.querySelector('hr')?.classList.contains(QUOTED)).toBe(true)
  })
  it("folds what comes after Outlook's appendonsend", () => {
    const r = html(
      '<div>Fine by me.</div><div id="appendonsend"></div><div>From: Bob</div><div>Old text</div>'
    )
    expect(split(r.html)).toEqual({ shown: 'Fine by me.', folded: 'From: Bob Old text' })
  })
  it("folds Outlook's From/Sent block and everything after it, in English or Swedish", () => {
    const en = html(
      '<div class="WordSection1"><p>Agreed.</p><div><div style="border-top:solid #E1E1E1 1pt"><p><b>From:</b> Bob <br><b>Sent:</b> 7 December<br><b>To:</b> Dave<br><b>Subject:</b> Numbers</p></div></div><p>Could you send them?</p></div>'
    )
    expect(split(en.html).shown).toBe('Agreed.')
    expect(split(en.html).folded).toContain('Could you send them?')
    const sv = html(
      '<p>Absolut.</p><p><b>Från:</b> Bob<br><b>Skickat:</b> den 7 december<br><b>Till:</b> Dave<br><b>Ämne:</b> Siffror</p><p>Gammalt</p>'
    )
    expect(split(sv.html).shown).toBe('Absolut.')
  })
  it('folds "-----Original Message-----" and what follows', () => {
    const r = html('<div>Done.</div><div>-----Original Message-----<br>From: Bob</div><div>Old</div>')
    expect(split(r.html)).toEqual({ shown: 'Done.', folded: '-----Original Message-----From: Bob Old' })
  })
  it("folds Apple Mail's and Thunderbird's cited quote", () => {
    const apple = html(
      '<div>Yes, Friday.</div><div><br><blockquote type="cite"><div>On 7 Dec, Bob wrote:</div><div>Friday?</div></blockquote></div>'
    )
    expect(split(apple.html)).toEqual({ shown: 'Yes, Friday.', folded: 'On 7 Dec, Bob wrote:Friday?' })
    const thunderbird = html(
      '<p>Thanks!</p><div class="moz-cite-prefix">On 7 Dec Bob wrote:<br></div><blockquote type="cite">Old</blockquote>'
    )
    expect(split(thunderbird.html)).toEqual({ shown: 'Thanks!', folded: 'On 7 Dec Bob wrote: Old' })
  })
  it("folds Hubbub's own and Nextcloud Mail's quotes", () => {
    const own = html(
      '<div>Answer</div><div><br></div><div>On 7 Dec 2026, Bob wrote:</div><blockquote type="cite">Question</blockquote>'
    )
    expect(split(own.html)).toEqual({ shown: 'Answer', folded: 'On 7 Dec 2026, Bob wrote: Question' })
    const nc = html(
      '<p>Answer</p><p></p><div class="quote">"Bob" bob@example.test – 7 Dec<br><blockquote>Question</blockquote></div>'
    )
    expect(split(nc.html)).toEqual({ shown: 'Answer', folded: '"Bob" bob@example.test – 7 DecQuestion' })
  })
  it('folds an ordinary blockquote only after a line saying who wrote it', () => {
    expect(html('<p>He said:</p><blockquote>Words to keep</blockquote>').found).toBe(false)
    expect(html('<p>Ok</p><p>Den 7 dec. 2026 skrev Bob:</p><blockquote>Fråga</blockquote>').found).toBe(true)
  })
  it('leaves a quote with answers after it (only one at the end is folded)', () => {
    const r = html('<blockquote type="cite">Question one?</blockquote><p>Yes.</p>')
    expect(r.found).toBe(false)
    expect(r.html).toBe('<blockquote type="cite">Question one?</blockquote><p>Yes.</p>')
  })
  it('never folds the whole message', () => {
    expect(html('<blockquote type="cite">Only the quote</blockquote>').found).toBe(false)
    expect(html('<div id="divRplyFwdMsg">From: Bob</div><div>All of it</div>').found).toBe(false)
    expect(html('<div class="gmail_quote">On Mon, Bob wrote: x</div>').found).toBe(false)
  })
  it('keeps a picture above the quote as something to read', () => {
    const r = html('<img src="data:image/png;base64,AA=="><blockquote type="cite">Old</blockquote>')
    expect(r.found).toBe(true)
  })
  it('never folds a forwarded message', () => {
    const quote = '<p>FYI</p><blockquote type="cite">The plan</blockquote>'
    expect(html(quote, 'Fwd: Plan').found).toBe(false)
    expect(html(quote, 'VB: Plan').found).toBe(false)
    expect(html(quote, 'Re: Fwd: Plan').found).toBe(true)
    expect(
      html(
        '<p>FYI</p><div class="gmail_quote"><div class="gmail_attr">---------- Forwarded message ---------<br>From: Bob</div>Text</div>',
        'Plan'
      ).found
    ).toBe(false)
    expect(
      html(
        '<p>See below</p><div>Begin forwarded message:</div><blockquote type="cite">Text</blockquote>',
        'Plan'
      ).found
    ).toBe(false)
  })
  it('keeps style sheets', () => {
    const r = html('<style>p{color:red}</style><p>Hi</p><blockquote type="cite">Old</blockquote>')
    expect(r.html.startsWith('<style>p{color:red}</style>')).toBe(true)
  })
  it('leaves an empty message alone', () => {
    expect(html('')).toEqual({ html: '', found: false })
  })
})

describe('markQuoted, plain text', () => {
  // As mailparser shows plain text
  const PLAIN =
    '<p>Thanks, that answers it.</p><p>Frank</p><p>On Mon, 7 Dec 2026 at 10:00, Bob &lt;bob@example.test&gt; wrote:<br/>&gt; Here is the answer.<br/>&gt;<br/>&gt; &gt; What is it?</p>'

  it('folds the ">" lines at the end and the line saying who wrote them', () => {
    const r = plain(PLAIN)
    expect(r.found).toBe(true)
    expect(split(r.html)).toEqual({
      shown: 'Thanks, that answers it.Frank',
      folded:
        'On Mon, 7 Dec 2026 at 10:00, Bob <bob@example.test> wrote:> Here is the answer.>> > What is it?'
    })
    // Its paragraph goes with it, margins and all
    const doc = new DOMParser().parseFromString(r.html, 'text/html')
    expect(doc.querySelectorAll('p')[2].classList.contains(QUOTED)).toBe(true)
  })
  it('folds ">" lines without a line above them too', () => {
    const r = plain('<p>Yes.<br/>&gt; Will you come?<br/>&gt; Bob</p>')
    expect(split(r.html)).toEqual({ shown: 'Yes.', folded: '> Will you come? > Bob' })
  })
  it('as Nextcloud Mail shows plain text, a line to a <div>', () => {
    const r = plain(
      '<div>Yes</div><div><br></div><div>Den 7 dec. 2026 skrev Bob:</div><div>&gt; Kommer du?</div><div><br></div>'
    )
    expect(split(r.html)).toEqual({ shown: 'Yes', folded: 'Den 7 dec. 2026 skrev Bob: > Kommer du?' })
  })
  it("folds from Outlook's plain text lines", () => {
    const original = plain('<p>Done.</p><p>-----Original Message-----<br/>From: Bob<br/>Old</p>')
    expect(split(original.html).shown).toBe('Done.')
    const from = plain('<p>Done.</p><p>From: Bob<br/>Sent: Monday<br/>To: Dave<br/>Subject: x</p><p>Old</p>')
    expect(split(from.html)).toEqual({
      shown: 'Done.',
      folded: 'From: BobSent: MondayTo: DaveSubject: x Old'
    })
  })
  it('leaves answers written between the quoted lines', () => {
    expect(plain('<p>Hi<br/>&gt; Point one?<br/>Done.</p><p>&gt; Point two?<br/>Tomorrow.</p>').found).toBe(
      false
    )
    expect(plain('<p>No quote here</p>').found).toBe(false)
  })
  it('never folds the whole message', () => {
    expect(plain('<p>On Mon, Bob wrote:<br/>&gt; Only this</p>').found).toBe(false)
    expect(plain('<p>&gt; Only this</p>').found).toBe(false)
  })
  it('never a forwarded message', () => {
    expect(plain(PLAIN, 'Fw: Plan').found).toBe(false)
    expect(
      plain('<p>FYI</p><p>---------- Forwarded message ---------- wrote:<br/>&gt; x</p>', 'Plan').found
    ).toBe(false)
  })
})
