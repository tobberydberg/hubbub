// A folder's messages are read a page at a time, the newest first. The place to go on from is the last
// message read (its UID), not how many were read: counting skips messages whenever some were deleted or
// moved away meanwhile (everything below moves up), and shows some twice when new mail arrived.

/**
 * The next page of a folder's UIDs (newest first): those below `before`, the UID the last page ended
 * with, or from `offset` when there's none. `next` is where the page after it goes on, when there's more.
 */
export function pageOfUids(
  uids: number[],
  opts: { offset?: number; before?: number; limit: number }
): { page: number[]; next?: number } {
  const before = opts.before
  const rest =
    before && before > 0 ? uids.filter((u) => u < before) : uids.slice(Math.max(0, opts.offset ?? 0))
  const page = rest.slice(0, opts.limit)
  return { page, ...(rest.length > page.length && page.length ? { next: page[page.length - 1] } : {}) }
}
