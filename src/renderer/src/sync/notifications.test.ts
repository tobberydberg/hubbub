import { describe, expect, it } from 'vitest'
import { isFileLink, talkLinkTarget } from './notifications'

describe('talkLinkTarget', () => {
  const server = 'https://cloud.example.com'
  it('finds the conversation and the message', () => {
    expect(talkLinkTarget('https://cloud.example.com/call/abc123#message_226', server)).toEqual({
      token: 'abc123',
      messageId: 226
    })
    expect(talkLinkTarget('https://cloud.example.com/index.php/call/abc123', server)).toEqual({
      token: 'abc123',
      messageId: undefined
    })
  })

  it('leaves other links alone', () => {
    expect(talkLinkTarget('https://cloud.example.com/apps/files/?fileid=3', server)).toBeNull()
    expect(talkLinkTarget('https://other.example.com/call/abc123', server)).toBeNull()
    expect(talkLinkTarget('', server)).toBeNull()
  })
})

describe('isFileLink', () => {
  it('knows links to Nextcloud Files on this server', () => {
    const server = 'https://example.com/cloud'
    expect(isFileLink('https://example.com/cloud/f/266', server)).toBe(true)
    expect(isFileLink('https://example.com/cloud/index.php/f/266', server)).toBe(true)
    expect(isFileLink('https://example.com/cloud/apps/files/?dir=/Talk', server)).toBe(true)
    expect(isFileLink('https://example.com/cloud/index.php/apps/files/files/266?openfile=true', server)).toBe(
      true
    )
    expect(isFileLink('https://example.com/cloud/apps/files_sharing/x', server)).toBe(false)
    expect(isFileLink('https://example.com/cloud/apps/deck/board/1', server)).toBe(false)
    expect(isFileLink('https://other.example/cloud/f/266', server)).toBe(false)
    expect(isFileLink('nonsense', server)).toBe(false)
  })
})
