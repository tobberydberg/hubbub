import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Which signatures an update of the macOS app may have. codesign is a stand-in here that knows each app's
// signature and checks the parts of a requirement Hubbub uses, as the real one does; Electron's download
// is one too.

const BUNDLE_ID = 'io.github.tobberydberg.hubbub'
const TEAM = 'VGBA77JB93'
const ROOT = '5e1f0000aaaa'

/** A signature: with Hubbub's own certificate (its root's hash), a Developer ID (its team), or ad hoc */
interface Signature {
  identifier: string
  root?: string
  team?: string
  broken?: boolean
}
const selfSigned = (root = ROOT, identifier = BUNDLE_ID): Signature => ({ identifier, root })
const developerId = (team = TEAM, identifier = BUNDLE_ID): Signature => ({ identifier, team })
const adHoc = (identifier = BUNDLE_ID): Signature => ({ identifier })

/** As `codesign -d -r-` prints it */
function designated(s: Signature): string {
  if (s.root) return `identifier "${s.identifier}" and certificate root = H"${s.root}"`
  if (s.team) {
    return (
      `identifier "${s.identifier}" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] ` +
      `/* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */ and certificate ` +
      `leaf[subject.OU] = ${s.team}`
    )
  }
  return 'cdhash H"0123456789abcdef"'
}

/** Whether a signature satisfies a requirement made of the clauses Hubbub's use, joined with "and" */
function satisfies(s: Signature, requirement: string): boolean {
  return requirement.split(' and ').every((clause) => {
    clause = clause.replace('/* exists */', 'exists').trim()
    let m: RegExpExecArray | null
    if ((m = /^identifier "(.+)"$/.exec(clause))) return s.identifier === m[1]
    if ((m = /^certificate root = H"(.+)"$/.exec(clause))) return s.root === m[1]
    if ((m = /^certificate leaf\[subject\.OU\] = "?([A-Z0-9]+)"?$/.exec(clause))) return s.team === m[1]
    if (
      clause === 'anchor apple generic' ||
      clause === 'certificate 1[field.1.2.840.113635.100.6.2.6] exists' ||
      clause === 'certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    )
      return s.team !== undefined
    throw new Error(`Unknown requirement clause: ${clause}`)
  })
}

const execPath = '/Applications/Hubbub.app/Contents/MacOS/Hubbub'
const RUNNING = '/Applications/Hubbub.app'
let signatures: Record<string, Signature> = {}
/** The app the update's zip holds */
let downloaded: Signature = developerId()
let downloadedId = BUNDLE_ID
const calls: string[][] = []
const signatureOf = (path: string): Signature | undefined =>
  path.includes('hubbub-update-') ? downloaded : signatures[path]

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  execFile: (cmd: string, args: string[], done: (err: Error | null, out?: object) => void) => {
    calls.push([cmd, ...args])
    const ok = (stdout = '', stderr = ''): void => done(null, { stdout, stderr })
    const fail = (message: string): void => done(new Error(message))
    if (cmd === 'ditto') return ok()
    if (cmd === '/usr/libexec/PlistBuddy') return ok(`${downloadedId}\n`)
    if (cmd !== 'codesign') return fail(`unexpected ${cmd}`)
    const path = args[args.length - 1]
    const s = signatureOf(path)
    if (!s) return fail(`${path}: code object is not signed at all`)
    if (args[0] === '-d') return ok(`designated => ${designated(s)}\n`, `Executable=${path}\n`)
    if (s.broken) return fail(`${path}: a sealed resource is missing or invalid`)
    const r = args.indexOf('-R')
    if (r >= 0 && !satisfies(s, args[r + 1].replace(/^=/, ''))) {
      return fail('test-requirement: code failed to satisfy specified code requirement(s)')
    }
    return ok()
  }
}))

const body = Buffer.from('the zip')
vi.mock('electron', () => ({
  app: { isPackaged: true },
  net: {
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': String(body.length) }),
      body: (async function* () {
        yield new Uint8Array(body)
      })()
    })
  }
}))
vi.mock('./i18n', () => ({ mt: (key: string) => key }))

Object.defineProperty(process, 'execPath', { value: execPath })
const {
  checkUpdateSignature,
  currentBundle,
  DEVELOPER_ID_REQUIREMENT,
  downloadMacUpdate,
  updateRequirements
} = await import('./mac-update')

const UPDATE = '/tmp/hubbub-test/Hubbub.app'
const accepts = (update: Signature): Promise<void> => {
  signatures[UPDATE] = update
  return checkUpdateSignature(UPDATE)
}

beforeEach(() => {
  signatures = { [RUNNING]: selfSigned() }
  downloaded = developerId()
  downloadedId = BUNDLE_ID
  calls.length = 0
})

// The updater only ever runs on macOS: elsewhere (the Windows build's tests) its paths are that system's
const onMac = describe.skipIf(process.platform === 'win32')

describe('the Developer ID requirement', () => {
  it('is Apple’s for a Developer ID Application certificate of Hubbub’s team, for Hubbub', () => {
    expect(DEVELOPER_ID_REQUIREMENT).toBe(
      'identifier "io.github.tobberydberg.hubbub" and anchor apple generic and ' +
        'certificate 1[field.1.2.840.113635.100.6.2.6] exists and ' +
        'certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "VGBA77JB93"'
    )
  })
  it('is the one the release workflow checks a Developer ID build against', () => {
    const workflow = readFileSync(resolve(__dirname, '../../.github/workflows/release.yml'), 'utf8')
    expect(workflow).toContain(`'=${DEVELOPER_ID_REQUIREMENT}'`)
  })
  it('an update is checked against the running app’s own requirement first, then the Developer ID', () => {
    expect(updateRequirements('identifier "x" and certificate root = H"ab"')).toEqual([
      'identifier "x" and certificate root = H"ab"',
      DEVELOPER_ID_REQUIREMENT
    ])
    expect(updateRequirements(null)).toEqual([])
  })
})

onMac('an update of Hubbub signed with its own certificate', () => {
  it('is accepted signed with the same certificate', async () => {
    await expect(accepts(selfSigned())).resolves.toBeUndefined()
  })
  it('is accepted signed with Hubbub’s Developer ID', async () => {
    await expect(accepts(developerId())).resolves.toBeUndefined()
  })
  it('is refused signed with another team’s Developer ID', async () => {
    await expect(accepts(developerId('A1B2C3D4E5'))).rejects.toThrow('polish2.update.notSigned')
  })
  it('is refused signed with another certificate', async () => {
    await expect(accepts(selfSigned('0ther0000000'))).rejects.toThrow('polish2.update.notSigned')
  })
  it('is refused signed ad hoc', async () => {
    await expect(accepts(adHoc())).rejects.toThrow('polish2.update.notSigned')
  })
  it('is refused when it is another app, even signed with Hubbub’s certificate or Developer ID', async () => {
    await expect(accepts(developerId(TEAM, 'com.example.other'))).rejects.toThrow('polish2.update.notSigned')
    await expect(accepts(selfSigned(ROOT, 'com.example.other'))).rejects.toThrow('polish2.update.notSigned')
  })
  it('is refused when its signature is broken, before any requirement', async () => {
    await expect(accepts({ ...developerId(), broken: true })).rejects.toThrow('sealed resource')
    expect(calls.filter((c) => c.includes('-R'))).toEqual([])
  })
  it('signed with the same certificate, needs no second check', async () => {
    await accepts(selfSigned())
    expect(calls.filter((c) => c.includes('-R'))).toHaveLength(1)
  })
})

onMac('an update of Hubbub signed with its Developer ID', () => {
  beforeEach(() => {
    signatures[RUNNING] = developerId()
  })
  it('is accepted signed with the same Developer ID', async () => {
    await expect(accepts(developerId())).resolves.toBeUndefined()
  })
  it('is refused signed with Hubbub’s own certificate, another team’s Developer ID, or ad hoc', async () => {
    for (const update of [selfSigned(), developerId('A1B2C3D4E5'), adHoc()]) {
      await expect(accepts(update)).rejects.toThrow('polish2.update.notSigned')
    }
  })
})

onMac('an update of a build signed ad hoc (one’s own)', () => {
  it('only needs a valid signature', async () => {
    signatures[RUNNING] = adHoc()
    await expect(accepts(adHoc())).resolves.toBeUndefined()
    await expect(accepts(selfSigned('0ther0000000'))).resolves.toBeUndefined()
    await expect(accepts({ ...adHoc(), broken: true })).rejects.toThrow()
  })
})

onMac('downloadMacUpdate', () => {
  const files = () => [
    {
      url: `Hubbub-0.19.0-${process.arch === 'arm64' ? 'arm64-' : ''}mac.zip`,
      sha512: createHash('sha512').update(body).digest('base64')
    }
  ]
  it('checks the downloaded app’s signature: one signed with the Developer ID is the new Hubbub.app', async () => {
    expect(currentBundle()).toBe(RUNNING)
    const app = await downloadMacUpdate(files(), 'https://example.com/', () => {})
    expect(app).toMatch(/hubbub-update-.*\/Hubbub\.app$/)
    expect(calls.some((c) => c[0] === 'codesign' && c.includes(`=${DEVELOPER_ID_REQUIREMENT}`))).toBe(true)
  })
  it('throws one with another signature away', async () => {
    downloaded = developerId('A1B2C3D4E5')
    const err = await downloadMacUpdate(files(), 'https://example.com/', () => {}).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('polish2.update.notSigned')
    // ditto -x -k <zip> <the download's folder>
    expect(existsSync(calls.find((c) => c[0] === 'ditto')!.at(-1)!)).toBe(false)
  })
  it('refuses an app that isn’t Hubbub', async () => {
    downloadedId = 'com.example.other'
    downloaded = selfSigned()
    await expect(downloadMacUpdate(files(), 'https://example.com/', () => {})).rejects.toThrow(
      'polish2.update.notHubbub'
    )
  })
})
