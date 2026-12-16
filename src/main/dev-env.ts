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

/**
 * A local update feed to try the update messages with (HUBBUB_TEST_UPDATE_FEED, a generic feed's address
 * with its latest*.yml), only in a build that isn't installed: an installed Hubbub updates from GitHub
 * only. With HUBBUB_TEST_UPDATE_DOWNLOAD=1 the update is said to download and be ready, but nothing is
 * downloaded or installed.
 */
export function testUpdateFeed(
  env: Record<string, string | undefined>,
  packaged: boolean
): { url: string; download: boolean } | undefined {
  const url = env.HUBBUB_TEST_UPDATE_FEED
  if (packaged || !url || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) return undefined
  return { url, download: env.HUBBUB_TEST_UPDATE_DOWNLOAD === '1' }
}
