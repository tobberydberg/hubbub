/** A file name that stays a file name in the Downloads folder: no folders, no reserved characters */
export function safeFileName(name: string): string {
  const cleaned = name
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return cleaned.slice(0, 200) || 'download'
}
