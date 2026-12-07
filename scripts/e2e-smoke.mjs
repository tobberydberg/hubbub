#!/usr/bin/env node
// End-to-end smoke test: starts the built app (npm run build first) on a throwaway profile against the mock
// server (scripts/mock-server.mjs), signs in, opens a conversation, sends a message and opens Settings.
// The steps run inside the window (scripts/e2e/smoke-page.js, through the development hook
// HUBBUB_SCREENSHOT_JS, which an installed Hubbub ignores); this script checks what they saw, that the mock
// got the message, and that nothing went wrong in the log.
//
//   npm run build && npm run e2e
//   E2E_ARTIFACTS=/tmp/e2e npm run e2e        # keep the screenshot, the app's log and output there
//
// On Linux without a display, run it under xvfb-run.

import { spawn } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const electron = createRequire(import.meta.url)('electron')
/** The whole run, app and all; a run that takes longer has hung */
const DEADLINE = Number(process.env.E2E_TIMEOUT_MS || 150_000)
/** Errors that are expected against the mock, which has no Calendar or Contacts (WebDAV) */
const EXPECTED_ERRORS = [/Error occurred in handler for 'dav:[\w-]+': Error: HTTP 404\s*$/]

const work = mkdtempSync(join(tmpdir(), 'hubbub-e2e-'))
const artifacts = resolve(process.env.E2E_ARTIFACTS || join(work, 'artifacts'))
mkdirSync(artifacts, { recursive: true })
const profile = join(work, 'profile')
const message = `Hello from the smoke test ${Date.now().toString(36)}`

const freePort = () =>
  new Promise((ok, fail) => {
    const s = createServer()
    s.once('error', fail)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

/** Starts a process and resolves once a line of its output matches `ready` */
function start(cmd, args, env, ready, out) {
  const child = spawn(cmd, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  const started = new Promise((ok, fail) => {
    let seen = ''
    const onData = (chunk) => {
      out?.push(chunk)
      if (!ready) return
      seen += chunk
      if (ready.test(seen)) ok()
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.once('error', fail)
    if (ready) child.once('exit', (code) => fail(new Error(`${cmd} exited with ${code} before it was ready`)))
  })
  // Failing to start at all shows when the process is waited for
  started.catch(() => undefined)
  return { child, started }
}

const failures = []
const fail = (what) => failures.push(what)
let mock
let app

const timer = setTimeout(() => {
  fail(`the run took longer than ${DEADLINE / 1000} s`)
  app?.child.kill('SIGKILL')
}, DEADLINE)

try {
  const port = await freePort()
  const server = `http://127.0.0.1:${port}`
  mock = start(
    process.execPath,
    ['scripts/mock-server.mjs'],
    { ...process.env, PORT: String(port) },
    /on http/
  )
  await mock.started

  const page = readFileSync(join(root, 'scripts/e2e/smoke-page.js'), 'utf8')
  const env = { ...process.env }
  // A development build of the app, as `npm run dev` would start it but from out/
  for (const k of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'HUBBUB_DEV']) delete env[k]
  Object.assign(env, {
    HUBBUB_USER_DATA: profile,
    HUBBUB_DOWNLOADS: join(work, 'downloads'),
    HUBBUB_NO_KEYCHAIN: '1',
    HUBBUB_SCREENSHOT: join(artifacts, 'smoke.png'),
    HUBBUB_SCREENSHOT_DELAY: '1000',
    HUBBUB_SCREENSHOT_JS: `window.__e2e = ${JSON.stringify({ server, message })};\n${page}`
  })
  const output = []
  const args = ['.']
  // GitHub's Linux runners have no user namespaces for Chromium's sandbox unless the workflow allows them
  if (process.platform === 'linux' && process.env.E2E_NO_SANDBOX === '1') args.push('--no-sandbox')
  app = start(electron, args, env, null, output)
  const code = await new Promise((ok) => app.child.once('exit', (c, signal) => ok(signal ?? c)))
  const stdout = output.join('')
  writeFileSync(join(artifacts, 'app-output.txt'), stdout)
  if (code !== 0) fail(`the app exited with ${code}`)

  // The steps, as the window reported them
  const line = stdout.split('\n').find((l) => l.startsWith('[screenshot-js] '))
  const result = line ? JSON.parse(line.slice('[screenshot-js] '.length)) : null
  if (!result) fail('the window reported no result')
  for (const s of result?.steps ?? []) {
    const detail = s.ok ? (s.r === undefined ? '' : ` (${JSON.stringify(s.r)})`) : `: ${s.error}`
    console.log(`${s.ok ? 'PASS' : 'FAIL'} ${s.step}${detail}${s.ms === undefined ? '' : ` ${s.ms} ms`}`)
    if (!s.ok) fail(s.step)
  }
  for (const e of result?.errors ?? []) {
    if (EXPECTED_ERRORS.some((x) => x.test(e))) continue
    fail(`console error in the window: ${e.slice(0, 300)}`)
  }

  // The mock has the message, once
  const res = await fetch(
    `${server}/ocs/v2.php/apps/spreed/api/v1/chat/town-square?lookIntoFuture=0&limit=20`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from('alice:e2e').toString('base64')}`,
        'OCS-APIRequest': 'true',
        Accept: 'application/json'
      }
    }
  )
  const sent = ((await res.json()).ocs?.data ?? []).filter((m) => m.message === message)
  if (sent.length !== 1) fail(`the server has the sent message ${sent.length} times, not once`)
  else console.log('PASS the server got the message once')

  // Nothing went wrong that the app noticed: its log has no errors (it keeps what the window reports too)
  const logFile = join(profile, 'logs', 'hubbub.log')
  if (existsSync(logFile)) {
    copyFileSync(logFile, join(artifacts, 'hubbub.log'))
    const entries = readFileSync(logFile, 'utf8').split(/\n(?=\d{4}-\d\d-\d\dT)/)
    for (const entry of entries.filter((e) => / ERROR /.test(e.slice(0, 40)))) {
      if (!EXPECTED_ERRORS.some((x) => x.test(entry.split('\n')[0])))
        fail(`error in the log: ${entry.slice(0, 400)}`)
    }
  } else {
    fail('the app wrote no log')
  }
} catch (err) {
  fail(err instanceof Error ? err.message : String(err))
} finally {
  clearTimeout(timer)
  app?.child.kill()
  mock?.child.kill()
}

if (failures.length) {
  console.error(`\nSmoke test failed (artifacts in ${artifacts}):`)
  for (const f of failures) console.error(`  - ${f}`)
} else {
  console.log('\nSmoke test passed')
}
// The profile is thrown away; the artifacts are kept when asked for, or when something failed
rmSync(profile, { recursive: true, force: true })
if (!process.env.E2E_ARTIFACTS && !failures.length) rmSync(work, { recursive: true, force: true })
process.exit(failures.length ? 1 : 0)
