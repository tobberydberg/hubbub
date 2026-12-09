import { openExtension, opensInApp } from '@shared/open-file'

// The kinds of files Files can open in this computer's own app instead of inside Hubbub (Settings →
// Desktop → Opening files), by their extension. Plain text and Markdown aren't among them: they always open
// in Hubbub (any file's menu still offers the computer's app). Programs and scripts never open outside.

export type OpenGroup = 'documents' | 'spreadsheets' | 'presentations' | 'pdf' | 'images' | 'media'

const ENDINGS: Record<OpenGroup, string> = {
  documents: 'doc docx dot dotx odt ott odg rtf pages',
  spreadsheets: 'xls xlsx xlt xltx ods ots numbers',
  presentations: 'ppt pptx pps ppsx pot potx odp otp key',
  pdf: 'pdf',
  images: 'png jpg jpeg jpe gif webp bmp tif tiff heic heif avif',
  media: 'mp3 m4a aac wav flac ogg oga opus aif aiff mp4 m4v mov mkv webm avi wmv mpg mpeg ogv'
}

/** The kinds, in the order Settings shows them */
export const OPEN_GROUPS = Object.keys(ENDINGS) as OpenGroup[]

/** An extension the setting's choice of app for a kind is shown by ("pptx": PowerPoint or Keynote) */
export const GROUP_EXAMPLE: Record<OpenGroup, string> = {
  documents: 'docx',
  spreadsheets: 'xlsx',
  presentations: 'pptx',
  pdf: 'pdf',
  images: 'png',
  media: 'mp4'
}

const BY_ENDING = new Map(OPEN_GROUPS.flatMap((g) => ENDINGS[g].split(' ').map((ext) => [ext, g] as const)))

/** The kind a file is of, by its name; null for one that always opens in Hubbub */
export function openGroupOf(name: string): OpenGroup | null {
  if (!opensInApp(name)) return null
  return BY_ENDING.get(openExtension(name)) ?? null
}

/** Whether a file opens in the computer's app, as chosen in Settings (else in Hubbub) */
export const opensOutside = (name: string, choice: Partial<Record<OpenGroup, boolean>>): boolean => {
  const group = openGroupOf(name)
  return !!group && choice[group] === true
}

/** Whether a file can be opened in the computer's app at all (never a program or a script) */
export const canOpenOutside = (name: string): boolean => opensInApp(name)

/** The extension the computer's app for a file is looked up by */
export const extensionOf = (name: string): string => openExtension(name)

/** The app a file opens in outside Hubbub, as chosen in Settings: an app's id, or undefined for the default */
export const chosenApp = (name: string, apps: Partial<Record<OpenGroup, string>>): string | undefined => {
  const group = openGroupOf(name)
  return (group && apps[group]) || undefined
}
