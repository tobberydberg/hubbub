// Which files Hubbub opens in their app, from the downloads list, a mail's attachments and Files. Only kinds
// known to be something to look at or listen to: documents, pictures, sound, video, archives and plain
// text. Everything else (programs, scripts, installers, shortcuts, disk images, web pages, and whatever
// isn't known) is shown in its folder instead, for the user to decide.

const KINDS = {
  document:
    'pdf doc docx dot dotx xls xlsx xlt xltx ppt pptx pps ppsx pot potx odt ods odp odg odf ott ots otp rtf ' +
    'pages numbers key epub',
  text: 'txt text md markdown csv tsv log json yaml yml ics vcf eml',
  image: 'png jpg jpeg jpe gif webp bmp tif tiff heic heif avif ico',
  audio: 'mp3 m4a aac wav flac ogg oga opus wma aif aiff mid midi',
  video: 'mp4 m4v mov mkv webm avi wmv mpg mpeg 3gp ogv',
  archive: 'zip 7z rar tar gz tgz bz2 tbz2 xz txz zst'
}

const OPENS = new Set(Object.values(KINDS).flatMap((list) => list.split(' ')))

/**
 * The extension the system goes by, lower case and without the dot ('' for none). Windows ignores dots and
 * spaces at a name's end ("setup.exe. " runs as setup.exe), so they don't hide one here either.
 */
export function openExtension(path: string): string {
  const name = (path.split(/[\\/]/).pop() ?? '').replace(/[\s.]+$/, '')
  const dot = name.lastIndexOf('.')
  // A name that is only an extension (".bashrc") has none
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** Whether a file is of a kind Hubbub opens in its app; others are shown in their folder */
export function opensInApp(path: string): boolean {
  return OPENS.has(openExtension(path))
}
