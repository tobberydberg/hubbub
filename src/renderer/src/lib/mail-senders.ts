// Pictures of the people who send you mail: looked up once per address (on your Nextcloud, then in the
// company directory of a Microsoft 365 account), never on an outside service such as Gravatar, which
// would tell it who mails you. These are the pure parts; sync/mail-senders.ts looks them up.

export interface PictureSources {
  nextcloud: boolean
  microsoft: boolean
}

/** Where a picture is kept: per server, the sources allowed and the address (in lower case) */
export const pictureKey = (serverId: string, sources: PictureSources, email: string): string =>
  `${serverId}|${sources.nextcloud ? 'n' : ''}${sources.microsoft ? 'm' : ''}|${email.trim().toLowerCase()}`

/** An address's domain, in lower case ('' when it has none) */
export const domainOf = (email: string): string => {
  const at = email.lastIndexOf('@')
  return at < 0
    ? ''
    : email
        .slice(at + 1)
        .trim()
        .toLowerCase()
}

/**
 * Whether to look for someone in a Microsoft account's directory: only colleagues, those with an address
 * at the account's own domain (asking about everyone else would only cost requests)
 */
export const colleagueOf = (accountEmail: string, email: string): boolean =>
  !!domainOf(email) && domainOf(accountEmail) === domainOf(email)

/**
 * Runs jobs at most `limit` at a time, in the order they were asked for; each call resolves with its job's
 * result
 */
export function limiter(limit: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0
  const waiting: (() => void)[] = []
  const next = (): void => {
    if (running >= limit) return
    const start = waiting.shift()
    if (start) start()
  }
  return <T>(job: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        running++
        job()
          .then(resolve, reject)
          .finally(() => {
            running--
            next()
          })
      })
      next()
    })
}
