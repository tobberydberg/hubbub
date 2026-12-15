// electron-builder afterPack hook.
//
// 1. Electron fuses: turns off what Hubbub doesn't use, so that no other program can run its own code as
//    Hubbub (and so use Hubbub's camera, microphone and screen permissions, or its stored passwords):
//    running as plain Node (ELECTRON_RUN_AS_NODE), NODE_OPTIONS, --inspect, and loading the app from
//    anywhere but its own, integrity-checked app.asar. Pages on file:// get no more than a browser gives
//    them (Hubbub's own page is on app://hubbub/, see src/main/app-protocol.ts). The fuses must be flipped before signing, which
//    happens below on macOS, so electron-builder's own `electronFuses` (applied after this hook) isn't used.
//
// 2. macOS without an Apple Developer ID: signs the app with Hubbub's own (self-signed) certificate. Signed
//    ad hoc, every build is a different app to macOS, so permissions like Screen Recording are lost on each
//    update. Signed with the same certificate every time, macOS knows it is the same app. With a Developer
//    ID (MAC_CERTS in the release workflow), electron-builder signs and notarizes the app after this hook
//    instead, and this part doesn't run.
//
//    Runs only when HUBBUB_MAC_SIGN is set (the release workflow sets it, along with electron-builder's
//    own signing turned off by mac.identity=null):
//      HUBBUB_MAC_IDENTITY  the certificate's SHA-1 or name, or "-" to sign ad hoc
//      HUBBUB_MAC_KEYCHAIN  the keychain holding it
//    The hardened runtime is on: no other program can attach a debugger to Hubbub or have it load code
//    through DYLD_* variables, and so borrow its camera, microphone and screen permissions. Without an
//    Apple team ID it would also refuse Hubbub's own frameworks ("different Team IDs"), so this build has
//    its own entitlements (build/entitlements.mac.self-signed.plist), which turn that one check (library
//    validation) off; a Developer ID build keeps it, with build/entitlements.mac.plist.

const path = require('node:path')
const { signApp } = require('@electron/osx-sign')

exports.default = async function afterPack(context) {
  const darwin = context.electronPlatformName === 'darwin'
  const fuses = await context.packager.generateFuseConfig({
    // Flipping a fuse breaks the binary's own ad hoc signature; Apple Silicon won't start it unsigned
    resetAdHocDarwinSignature: darwin,
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false
  })
  await context.packager.addElectronFuses(context, fuses)

  if (!darwin || !process.env.HUBBUB_MAC_SIGN) return
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const identity = process.env.HUBBUB_MAC_IDENTITY || '-'
  const entitlements = path.resolve(__dirname, '../build/entitlements.mac.self-signed.plist')
  console.log(`  • signing ${path.basename(app)} with ${identity === '-' ? 'an ad hoc signature' : identity}`)
  await signApp({
    app,
    platform: 'darwin',
    identity,
    keychain: process.env.HUBBUB_MAC_KEYCHAIN || undefined,
    // The certificate isn't trusted by the system, which this check would require
    identityValidation: false,
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    optionsForFile: () => ({ hardenedRuntime: true, entitlements, timestamp: 'none' })
  })
}
