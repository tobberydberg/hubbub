// What the file viewer shows a file as, by its type (MIME) and its name: a picture, a PDF, a video, a sound,
// Markdown, text or code, a table (csv, xlsx), a Word document, a mail file, a zip's contents, an invitation,
// a contact card, an office document with the server's picture of it, or a card for anything else. Also
// how much of a file the viewer reads before it shows the card instead.

export type PreviewKind =
  | 'image'
  | 'svg'
  | 'pdf'
  | 'video'
  | 'audio'
  | 'markdown'
  | 'text'
  | 'csv'
  | 'xlsx'
  | 'docx'
  | 'office'
  | 'eml'
  | 'zip'
  | 'ics'
  | 'vcf'
  | 'other'

/** A file's ending, lower case, without the dot ('' when it has none) */
export function endingOf(name: string): string {
  const base = name.split('/').pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/** Pictures Chromium draws itself (HEIC and TIFF only through the server's preview) */
const IMAGES = new Set([
  'png',
  'jpg',
  'jpeg',
  'jpe',
  'gif',
  'webp',
  'bmp',
  'avif',
  'ico',
  'heic',
  'heif',
  'tif',
  'tiff'
])
const VIDEOS = new Set(['mp4', 'm4v', 'mov', 'webm', 'ogv', 'mkv'])
const AUDIO = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'weba'])
const OFFICE = new Set([
  'doc',
  'dot',
  'dotx',
  'docm',
  'odt',
  'ott',
  'rtf',
  'xls',
  'xlt',
  'xltx',
  'xlsm',
  'ods',
  'ots',
  'ppt',
  'pptx',
  'pot',
  'potx',
  'pps',
  'ppsx',
  'pptm',
  'odp',
  'otp',
  'odg'
])

/** Code and text by ending, with the language its colours follow (highlight.js's names) */
const CODE: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  html: 'xml',
  htm: 'xml',
  plist: 'xml',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  css: 'css',
  scss: 'scss',
  go: 'go',
  php: 'php',
  java: 'java',
  kt: 'kotlin',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  rs: 'rust',
  rb: 'ruby',
  swift: 'swift',
  ini: 'ini',
  toml: 'ini',
  conf: 'ini',
  cfg: 'ini',
  tf: 'ini',
  diff: 'diff',
  patch: 'diff',
  dockerfile: 'dockerfile',
  ps1: 'powershell',
  lua: 'lua',
  pl: 'perl',
  r: 'r'
}
const PLAIN = new Set([
  'txt',
  'log',
  'text',
  'env',
  'gitignore',
  'properties',
  'srt',
  'vtt',
  'tex',
  'rst',
  'nfo'
])
/** Names without an ending that are text */
const TEXT_NAMES =
  /^(readme|license|licence|copying|changelog|authors|notice|makefile|dockerfile|vagrantfile|gemfile|procfile)$/i

/** What the viewer shows a file as */
export function previewKind(name: string, mime?: string): PreviewKind {
  const ext = endingOf(name)
  const m = (mime ?? '').toLowerCase().split(';')[0].trim()
  if (ext === 'svg' || m === 'image/svg+xml') return 'svg'
  if (ext === 'pdf' || m === 'application/pdf') return 'pdf'
  if (ext === 'md' || ext === 'markdown' || m === 'text/markdown') return 'markdown'
  if (ext === 'csv' || ext === 'tsv' || m === 'text/csv' || m === 'text/tab-separated-values') return 'csv'
  if (ext === 'xlsx' || m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    return 'xlsx'
  if (ext === 'docx' || m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    return 'docx'
  if (ext === 'eml' || m === 'message/rfc822') return 'eml'
  if (ext === 'zip' || m === 'application/zip' || m === 'application/x-zip-compressed') return 'zip'
  if (ext === 'ics' || ext === 'ical' || m === 'text/calendar') return 'ics'
  if (ext === 'vcf' || ext === 'vcard' || m === 'text/vcard' || m === 'text/x-vcard') return 'vcf'
  if (IMAGES.has(ext) || /^image\//.test(m)) return 'image'
  if (VIDEOS.has(ext) || /^video\//.test(m)) return 'video'
  if (AUDIO.has(ext) || /^audio\//.test(m)) return 'audio'
  if (
    OFFICE.has(ext) ||
    /^application\/(vnd\.oasis\.opendocument|vnd\.ms-|msword|vnd\.openxmlformats)/.test(m)
  )
    return 'office'
  if (ext in CODE || PLAIN.has(ext) || (!ext && TEXT_NAMES.test(name.split('/').pop() ?? ''))) return 'text'
  if (/^text\//.test(m) || /^application\/(json|xml|x-yaml|javascript|x-sh|x-php|sql)/.test(m)) return 'text'
  return 'other'
}

/** The language a text file's colours follow; undefined for plain text */
export function codeLanguage(name: string): string | undefined {
  const base = (name.split('/').pop() ?? name).toLowerCase()
  if (base === 'dockerfile') return 'dockerfile'
  if (base === 'makefile') return 'makefile'
  return CODE[endingOf(name)]
}

const MB = 1024 * 1024

/**
 * The most of a file the viewer reads to show it (larger ones get the card for any file, with a note);
 * Infinity for what plays as it streams
 */
export const READ_LIMIT: Record<PreviewKind, number> = {
  image: 50 * MB,
  svg: 10 * MB,
  pdf: 200 * MB,
  video: Infinity,
  audio: Infinity,
  markdown: 50 * MB,
  text: 50 * MB,
  csv: 50 * MB,
  xlsx: 50 * MB,
  docx: 50 * MB,
  office: 0,
  eml: 50 * MB,
  zip: 200 * MB,
  ics: 10 * MB,
  vcf: 10 * MB,
  other: 0
}

/** Whether a file of a known size is too large for the viewer to read (unknown sizes are tried) */
export const tooLarge = (kind: PreviewKind, size: number | undefined): boolean =>
  size !== undefined && Number.isFinite(size) && size > READ_LIMIT[kind]

/** The badge on a file: its ending, short, and a colour for its kind */
export function badgeOf(name: string, kind: PreviewKind): { label: string; color: string } {
  const ext = endingOf(name)
  const label = (ext || (kind === 'other' ? 'FILE' : kind)).slice(0, 4).toUpperCase()
  const color =
    kind === 'pdf'
      ? '#d64545'
      : kind === 'docx' || (kind === 'office' && /^(doc|dot|odt|ott|rtf)/.test(ext))
        ? '#2b6cd4'
        : kind === 'xlsx' || kind === 'csv' || (kind === 'office' && /^(xl|od[s]|ots)/.test(ext))
          ? '#1f8a4c'
          : kind === 'office'
            ? '#c8642b'
            : kind === 'video'
              ? '#7a5cd6'
              : kind === 'audio'
                ? '#c0568f'
                : kind === 'eml'
                  ? '#2f7fd4'
                  : kind === 'zip'
                    ? '#9a7b2f'
                    : kind === 'ics' || kind === 'vcf'
                      ? '#3d8fa8'
                      : kind === 'image' || kind === 'svg'
                        ? '#2f9e6e'
                        : '#5a6478'
  return { label, color }
}
