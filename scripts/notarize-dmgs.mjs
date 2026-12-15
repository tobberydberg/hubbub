// Release workflow, macOS builds signed with a Developer ID: notarizes the disk images and staples their
// tickets to them, so that they open without macOS asking Apple first. electron-builder notarizes and
// staples the app before it puts it in the zip and the disk image, but doesn't notarize the disk image.
// Stapling changes the disk image, so its block map, and its size and checksum in latest-mac.yml, are made
// again.
//
// Credentials as electron-builder takes them: APPLE_API_KEY (the path of the .p8 file), APPLE_API_KEY_ID and
// APPLE_API_ISSUER, or else APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID.
//
// Usage: node scripts/notarize-dmgs.mjs dist

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap')
const { serializeToYaml } = require('builder-util')
const { load } = require('js-yaml')

const env = process.env
const auth = env.APPLE_ID
  ? [
      '--apple-id',
      env.APPLE_ID,
      '--password',
      env.APPLE_APP_SPECIFIC_PASSWORD,
      '--team-id',
      env.APPLE_TEAM_ID
    ]
  : ['--key', env.APPLE_API_KEY, '--key-id', env.APPLE_API_KEY_ID, '--issuer', env.APPLE_API_ISSUER]
if (auth.some((value) => !value)) {
  console.error('No notarization credentials (APPLE_API_KEY… or APPLE_ID…)')
  process.exit(1)
}

const dist = process.argv[2] ?? 'dist'
const dmgs = readdirSync(dist).filter((f) => f.endsWith('.dmg'))
if (!dmgs.length) {
  console.error(`No disk images in ${dist}`)
  process.exit(1)
}

const xcrun = (args, capture = false) =>
  execFileSync('xcrun', args, {
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit']
  })

/** What latest-mac.yml says about each file, by its name */
const updateInfoFile = join(dist, 'latest-mac.yml')
const updateInfo = load(readFileSync(updateInfoFile, 'utf8'))

for (const dmg of dmgs) {
  const file = join(dist, dmg)
  console.log(`Notarizing ${dmg}…`)
  const result = JSON.parse(
    xcrun(['notarytool', 'submit', file, ...auth, '--wait', '--output-format', 'json'], true)
  )
  if (result.status !== 'Accepted') {
    console.error(`${dmg}: notarization ${result.status}: ${result.message ?? ''}`)
    if (result.id) xcrun(['notarytool', 'log', result.id, ...auth])
    process.exit(1)
  }
  xcrun(['stapler', 'staple', file])

  const { size, sha512 } = await buildBlockMap(file, 'gzip', `${file}.blockmap`)
  const entries = (updateInfo.files ?? []).filter((f) => f.url === dmg)
  if (!entries.length) console.warn(`${dmg} isn't in latest-mac.yml`)
  for (const entry of entries) Object.assign(entry, { size, sha512 })
  if (updateInfo.path === dmg) updateInfo.sha512 = sha512
}
writeFileSync(updateInfoFile, serializeToYaml(updateInfo, false, true))
