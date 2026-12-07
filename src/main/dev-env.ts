// Development aids given in the environment. A Hubbub that is installed ignores them, so that another
// program can't start the user's Hubbub (with its camera, microphone and screen permissions) on a profile of
// its own making; someone testing an installed build says so on purpose with HUBBUB_DEV=1.

/** The profile folder to use instead of the usual one (HUBBUB_USER_DATA), if it's to be honoured */
export function profileOverride(
  env: Record<string, string | undefined>,
  packaged: boolean
): string | undefined {
  const dir = env.HUBBUB_USER_DATA
  if (!dir) return undefined
  return !packaged || env.HUBBUB_DEV === '1' ? dir : undefined
}
