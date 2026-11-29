import { describe, expect, it } from 'vitest'
import { mentionText, mentionsIn, withMentionIds, type DraftMention } from './draft-mentions'

describe('mentions by name in the message box', () => {
  it('shows the name and sends the id', () => {
    let mentions: DraftMention[] = []
    const jane = mentionText(mentions, 'Jane Doe', '@"jane doe"')
    mentions = jane.mentions
    const j = mentionText(mentions, 'Jane', '@jane2')
    mentions = j.mentions
    expect(jane.text).toBe('@Jane Doe')
    const text = `Hi ${jane.text} and ${j.text}, and @Jane Doe's colleague.`
    // The longer name wins, and a name followed by a letter isn't a mention
    expect(withMentionIds(text, mentions)).toBe('Hi @"jane doe" and @jane2, and @"jane doe"\'s colleague.')
    expect(withMentionIds('@Janet is not Jane', mentions)).toBe('@Janet is not Jane')
  })

  it('uses the id for a second person with the same name', () => {
    const first = mentionText([], 'Alex', '@alex1')
    const second = mentionText(first.mentions, 'Alex', '@alex2')
    expect(second.text).toBe('@alex2')
    expect(withMentionIds(`${first.text} ${second.text}`, second.mentions)).toBe('@alex1 @alex2')
  })

  it('leaves names with special characters and typed names alone', () => {
    const m = mentionText([], 'Anna (QA)', '@anna')
    expect(withMentionIds('Ping @Anna (QA) and @Bob', m.mentions)).toBe('Ping @anna and @Bob')
    expect(mentionsIn('nothing left', m.mentions)).toEqual([])
  })
})
