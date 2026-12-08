import { join, resolve, sep } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ protocol: {} }))
const { isAppUrl, MIME_TYPES, resolveAppPath } = await import('./app-protocol')

const root = resolve('/opt/Hubbub/resources/app.asar/out/renderer')

describe('resolveAppPath', () => {
  it('serves the page and its assets from the renderer folder, with their types', () => {
    expect(resolveAppPath(root, 'app://hubbub/index.html')).toEqual({
      file: join(root, 'index.html'),
      type: 'text/html; charset=utf-8'
    })
    expect(resolveAppPath(root, 'app://hubbub/')?.file).toBe(join(root, 'index.html'))
    expect(resolveAppPath(root, 'app://hubbub/assets/index-DcqJ6qUS.js')?.type).toBe(
      'text/javascript; charset=utf-8'
    )
    expect(resolveAppPath(root, 'app://hubbub/assets/vision_wasm_internal-566nrFcK.wasm')?.type).toBe(
      'application/wasm'
    )
    expect(resolveAppPath(root, 'app://hubbub/assets/a.woff2?v=1#x')?.type).toBe('font/woff2')
    expect(resolveAppPath(root, 'app://hubbub/assets/My%20Font.woff')?.file).toBe(
      join(root, 'assets', 'My Font.woff')
    )
  })
  it('never leaves the folder', () => {
    for (const address of [
      'app://hubbub/../main/index.js',
      'app://hubbub/assets/../../main/index.js',
      'app://hubbub/%2e%2e/main/index.js',
      'app://hubbub/%2E%2E/%2E%2E/package.json',
      'app://hubbub/assets/..%2f..%2fmain%2findex.js',
      'app://hubbub/assets/..%5c..%5cmain%5cindex.js',
      'app://hubbub/assets%2f..%2f..%2fpackage.json',
      'app://hubbub/%00.html',
      'app://hubbub/C:%5cWindows%5cwin.ini',
      'app://hubbub/.env.json',
      'app://hubbub/%',
      'app://hubbub//etc/passwd.html'
    ]) {
      const hit = resolveAppPath(root, address)
      if (hit) expect(hit.file.startsWith(root + sep), address).toBe(true)
      expect(hit === null || !hit.file.includes('..'), address).toBe(true)
    }
    expect(resolveAppPath(root, 'app://hubbub/../main/index.js')?.file).not.toBe(
      resolve(root, '../main/index.js')
    )
  })
  it('refuses other hosts, schemes and types', () => {
    expect(resolveAppPath(root, 'app://other/index.html')).toBeNull()
    expect(resolveAppPath(root, 'app://user:pw@hubbub/index.html')).toBeNull()
    expect(resolveAppPath(root, 'file:///index.html')).toBeNull()
    expect(resolveAppPath(root, 'hubbub-media://hubbub/index.html')).toBeNull()
    expect(resolveAppPath(root, 'app://hubbub/assets/index.js.map')).toBeNull()
    expect(resolveAppPath(root, 'app://hubbub/package')).toBeNull()
    expect(resolveAppPath(root, 'not a url')).toBeNull()
  })
  it('knows a type for every kind of file the build makes', () => {
    for (const ext of ['.html', '.js', '.css', '.wasm', '.tflite', '.woff', '.woff2'])
      expect(MIME_TYPES[ext], ext).toBeTruthy()
  })
})

describe('isAppUrl', () => {
  it('is app://hubbub/ only', () => {
    expect(isAppUrl(new URL('app://hubbub/index.html'))).toBe(true)
    expect(isAppUrl(new URL('app://hubbub.evil/index.html'))).toBe(false)
    expect(isAppUrl(new URL('app://evil/hubbub'))).toBe(false)
    expect(isAppUrl(new URL('https://hubbub/'))).toBe(false)
  })
})
