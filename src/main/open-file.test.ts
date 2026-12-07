import { describe, expect, it } from 'vitest'
import { openExtension, opensInApp } from './open-file'

describe('opensInApp', () => {
  it('opens documents, pictures, sound, video, archives and plain text', () => {
    for (const name of ['report.pdf', 'notes.docx', 'photo.jpg', 'song.mp3', 'clip.mp4', 'all.zip', 'a.txt'])
      expect(opensInApp(name), name).toBe(true)
    expect(opensInApp('/Users/someone/Downloads/Budget 2026.xlsx')).toBe(true)
    expect(opensInApp('C:\\Users\\someone\\Downloads\\photo.png')).toBe(true)
  })

  it('doesn’t open programs, scripts, installers, shortcuts or disk images', () => {
    const names =
      'a.app a.exe a.msi a.bat a.cmd a.com a.scr a.ps1 a.vbs a.js a.jar a.sh a.command a.pkg a.dmg a.deb ' +
      'a.rpm a.appimage a.run a.bin a.lnk a.reg a.workflow a.terminal a.tool a.hta a.wsf a.wsh a.vbe a.jse ' +
      'a.cpl a.msc a.pif a.url a.msix a.appx a.application a.chm a.scf a.xll a.iso a.img a.py a.desktop ' +
      'a.inetloc a.fileloc a.webloc a.scpt a.applescript a.action a.jnlp a.html a.htm a.svg a.docm a.xlsm'
    for (const name of names.split(' ')) expect(opensInApp(name), name).toBe(false)
  })

  it('goes by the last extension', () => {
    expect(opensInApp('invoice.pdf.exe')).toBe(false)
    expect(opensInApp('photo.jpg.lnk')).toBe(false)
    expect(opensInApp('setup.exe.pdf')).toBe(true)
    expect(opensInApp('archive.tar.gz')).toBe(true)
  })

  it('isn’t fooled by dots and spaces at the end, which Windows ignores', () => {
    expect(opensInApp('setup.exe.')).toBe(false)
    expect(opensInApp('setup.exe ')).toBe(false)
    expect(opensInApp('report.pdf.exe . .')).toBe(false)
    expect(opensInApp('report.pdf. ')).toBe(true)
  })

  it('ignores case', () => {
    expect(opensInApp('REPORT.PDF')).toBe(true)
    expect(opensInApp('Setup.EXE')).toBe(false)
    expect(opensInApp('run.Hta')).toBe(false)
  })

  it('doesn’t open a file without an extension, or of an unknown kind', () => {
    expect(opensInApp('README')).toBe(false)
    expect(opensInApp('.bashrc')).toBe(false)
    expect(opensInApp('pdf')).toBe(false)
    expect(opensInApp('')).toBe(false)
    expect(opensInApp('folder.pdf/program')).toBe(false)
    expect(opensInApp('thing.somethingnew')).toBe(false)
  })

  it('tells the extension', () => {
    expect(openExtension('a/b/Photo.JPG')).toBe('jpg')
    expect(openExtension('name.')).toBe('')
  })
})
