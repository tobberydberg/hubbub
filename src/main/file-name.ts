/** Names Windows keeps for devices, with any extension ("NUL.txt" is the device too) */
const RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i

const trim = (name: string): string => name.replace(/^[\s.]+|[\s.]+$/g, '')

/**
 * A file name that stays a file name in the Downloads folder: no folders, no reserved characters or names,
 * and no dots or spaces at its end (Windows drops those, which would turn "a.exe." into "a.exe")
 */
export function safeFileName(name: string): string {
  const cleaned = trim(
    name
      .split(/[\\/]/)
      .pop()!
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
  )
  // Cut to length, which may leave a dot or space at the end again
  const cut = trim(cleaned.slice(0, 200))
  return (RESERVED.test(cut) ? `_${cut}` : cut) || 'download'
}
