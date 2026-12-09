import { describe, expect, it } from 'vitest'
import {
  applicationDirs,
  desktopCandidates,
  exeName,
  expandEnv,
  linuxMime,
  openWithListOf,
  parseDesktopEntry,
  parseGioMime,
  parseMacApps,
  parseRegSubkeys,
  parseRegValues,
  windowsCommand
} from './open-with-parse'

// What the systems say about the apps for a kind of file, as they say it (only macOS can be run here)

describe('macOS', () => {
  it('the apps LaunchServices lists, each once, only app bundles', () => {
    const out = JSON.stringify([
      { path: '/Applications/Microsoft Word.app', name: 'Microsoft Word', default: true },
      { path: '/Applications/LibreOffice.app', name: 'LibreOffice.app', default: false },
      { path: '/Applications/LibreOffice.app', name: 'LibreOffice', default: false },
      { path: '/usr/bin/evil', name: 'Evil', default: false },
      { path: 'relative.app', name: 'Relative', default: false },
      { path: '/Applications/Nameless.app', name: '', default: false }
    ])
    expect(parseMacApps(out)).toEqual([
      { id: '/Applications/Microsoft Word.app', name: 'Microsoft Word', isDefault: true },
      { id: '/Applications/LibreOffice.app', name: 'LibreOffice', isDefault: false }
    ])
  })
  it('the system’s go-between for calendar files, by the app it hands them to, and once', () => {
    const out = JSON.stringify([
      {
        path: '/System/Library/CoreServices/CalendarFileHandler.app',
        name: 'CalendarFileHandler',
        default: true
      },
      { path: '/System/Applications/Calendar.app', name: 'Calendar', default: false },
      { path: '/Applications/Microsoft Outlook.app', name: 'Microsoft Outlook', default: false }
    ])
    expect(parseMacApps(out).map((a) => [a.name, a.isDefault])).toEqual([
      ['Calendar', true],
      ['Microsoft Outlook', false]
    ])
  })
  it('nothing from output that isn’t the list', () => {
    expect(parseMacApps('')).toEqual([])
    expect(parseMacApps('{"a":1}')).toEqual([])
    expect(parseMacApps('execution error')).toEqual([])
  })
})

describe('Windows', () => {
  const progids = [
    '',
    'HKEY_CLASSES_ROOT\\.docx\\OpenWithProgids',
    '    Word.Document.12    REG_SZ    ',
    '    LibreOffice.WriterDocument.1    REG_SZ    ',
    '    AppXabc123    REG_NONE    ',
    ''
  ].join('\r\n')

  it('a key’s values', () => {
    const v = parseRegValues(progids)
    expect([...v.keys()]).toEqual(['Word.Document.12', 'LibreOffice.WriterDocument.1', 'AppXabc123'])
    const def = parseRegValues(
      'HKEY_CLASSES_ROOT\\.docx\r\n    (Default)    REG_SZ    Word.Document.12\r\n    Content Type    REG_SZ    application/x\r\n'
    )
    expect(def.get('')).toEqual({ type: 'REG_SZ', data: 'Word.Document.12' })
    expect(def.get('Content Type')?.data).toBe('application/x')
  })

  it('the programs a user opened the kind with, and the subkeys of a key', () => {
    const list = parseRegValues(
      [
        'HKEY_CURRENT_USER\\...\\OpenWithList',
        '    a    REG_SZ    WINWORD.EXE',
        '    b    REG_SZ    soffice.exe',
        '    c    REG_SZ    notes.lnk',
        '    MRUList    REG_SZ    ba'
      ].join('\r\n')
    )
    expect(openWithListOf(list)).toEqual(['WINWORD.EXE', 'soffice.exe'])
    const keys = parseRegSubkeys(
      [
        'HKEY_CLASSES_ROOT\\.docx\\OpenWithList',
        'HKEY_CLASSES_ROOT\\.docx\\OpenWithList\\WINWORD.EXE',
        'HKEY_CLASSES_ROOT\\.docx\\OpenWithList\\WINWORD.EXE\\deeper',
        'HKEY_CLASSES_ROOT\\.docx\\OpenWithList\\wordpad.exe'
      ].join('\r\n'),
      'HKEY_CLASSES_ROOT\\.docx\\OpenWithList'
    )
    expect(keys).toEqual(['WINWORD.EXE', 'wordpad.exe'])
  })

  it('a command line as a program and its arguments, the file where it says', () => {
    const file = 'C:\\Users\\a\\AppData\\Roaming\\Hubbub\\x\\Report.docx'
    expect(windowsCommand('"C:\\Program Files\\LibreOffice\\program\\soffice.exe" -o "%1"', file)).toEqual({
      exe: 'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      args: ['-o', file]
    })
    expect(
      windowsCommand(
        '"C:\\Program Files\\Microsoft Office\\Root\\Office16\\WINWORD.EXE" /n "%1" /o "%u"',
        file
      )
    ).toEqual({
      exe: 'C:\\Program Files\\Microsoft Office\\Root\\Office16\\WINWORD.EXE',
      args: ['/n', file, '/o']
    })
    // Unquoted, with spaces in the path; no %1: the file last
    expect(windowsCommand('C:\\Program Files\\Foo App\\foo.exe --view', file)).toEqual({
      exe: 'C:\\Program Files\\Foo App\\foo.exe',
      args: ['--view', file]
    })
    expect(windowsCommand('"C:\\x\\viewer.exe" "%L" %*', file)?.args).toEqual([file])
    expect(windowsCommand('"C:\\x\\viewer.exe" /file=%1', file)?.args).toEqual([`/file=${file}`])
  })

  it('no program from a command that isn’t one', () => {
    expect(windowsCommand('', 'f')).toBeNull()
    expect(windowsCommand('rundll32.exe shell32.dll,Foo %1', 'f')).toBeNull()
    expect(windowsCommand('"C:\\x\\script.cmd" %1', 'f')).toBeNull()
    expect(windowsCommand('"C:\\x\\unclosed.exe %1', 'f')).toBeNull()
  })

  it('variables in a command, and a program’s name', () => {
    expect(expandEnv('%ProgramFiles%\\App\\app.exe "%1"', { PROGRAMFILES: 'C:\\Program Files' })).toBe(
      'C:\\Program Files\\App\\app.exe "%1"'
    )
    expect(expandEnv('%NOPE%\\a.exe', {})).toBe('%NOPE%\\a.exe')
    expect(exeName('C:\\Program Files\\LibreOffice\\program\\soffice.exe')).toBe('soffice')
  })
})

describe('Linux', () => {
  it('what gio mime says', () => {
    const out = [
      'Default application for “application/vnd.oasis.opendocument.text”: libreoffice-writer.desktop',
      'Registered applications:',
      '\tlibreoffice-writer.desktop',
      '\torg.gnome.TextEditor.desktop',
      'Recommended applications:',
      '\tlibreoffice-writer.desktop',
      '\tonlyoffice-desktopeditors.desktop'
    ].join('\n')
    expect(parseGioMime(out)).toEqual({
      default: 'libreoffice-writer.desktop',
      apps: [
        'libreoffice-writer.desktop',
        'org.gnome.TextEditor.desktop',
        'onlyoffice-desktopeditors.desktop'
      ]
    })
    expect(
      parseGioMime('No default applications for “x/y”\nRegistered applications:\n\tbad entry\n')
    ).toEqual({
      default: undefined,
      apps: []
    })
  })

  it('a .desktop file’s name', () => {
    const text = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=LibreOffice Writer',
      'Name[sv]=LibreOffice Writer (sv)',
      'Exec=libreoffice --writer %U',
      '',
      '[Desktop Action NewDocument]',
      'Name=New Document'
    ].join('\n')
    expect(parseDesktopEntry(text)).toEqual({ name: 'LibreOffice Writer', hidden: false })
    expect(parseDesktopEntry('[Desktop Entry]\nName=Gone\nHidden=true\n')).toEqual({
      name: 'Gone',
      hidden: true
    })
    expect(parseDesktopEntry('[Other]\nName=X\n')).toBeNull()
  })

  it('where .desktop files are', () => {
    const dirs = applicationDirs({ XDG_DATA_DIRS: '/usr/share/:/opt/share' }, '/home/a')
    expect(dirs.slice(0, 3)).toEqual([
      '/home/a/.local/share/applications',
      '/usr/share/applications',
      '/opt/share/applications'
    ])
    expect(desktopCandidates('kde4-okular.desktop', ['/usr/share/applications'])).toEqual([
      '/usr/share/applications/kde4-okular.desktop',
      '/usr/share/applications/kde4/okular.desktop'
    ])
  })

  it('the media type by extension', () => {
    expect(linuxMime('DOCX')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(linuxMime('ics')).toBe('text/calendar')
    expect(linuxMime('exe')).toBeUndefined()
  })
})
